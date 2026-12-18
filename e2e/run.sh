#!/usr/bin/env bash
# E2E-Tests mit Puppeteer im Docker gegen Wegwerf-Container (siehe e2e/README.md).
#   e2e/run.sh                         alle Regressionen (baut vorher das Image classroom-test)
#   e2e/run.sh share actas             nur diese Skripte
#   e2e/run.sh --upgrade NAME IMAGE    Upgrade-Test: NAME.cjs seed auf IMAGE, dann check auf classroom-test,
#                                      gleiches Volume (z. B. --upgrade stepkeys-upgrade ghcr.io/seals187/classroom:0.4.7)
#   NO_BUILD=1 e2e/run.sh …            ohne neues Image
#   JOBS=2 e2e/run.sh                  Anzahl paralleler Arbeiter (Standard 4, Ports 3001…300N)
# Jedes Skript bekommt eine frische App (eigene Datenbank). Volle Ausgabe: e2e/out/<skript>.log
set -uo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
ROOT=$(pwd -W 2>/dev/null || pwd)
E2E="$ROOT/e2e"
mkdir -p e2e/out

# Längste zuerst – so verteilt die Warteschlange gleichmäßig auf die Arbeiter.
ALL="share classes auftraege editor bandh publicui teststudent menufit selfclass stepkeys ended stale publictheme actas rowmenu publicsize bausteine hdr publicsize2"
JOBS=${JOBS:-4}
PUPPETEER=ghcr.io/puppeteer/puppeteer
ENVS=(-e TEACHER_USERNAME=test -e TEACHER_PASSWORD=testtest123 -e TZ=Europe/Zurich)

[ "${NO_BUILD:-}" = 1 ] || docker build -q -t classroom-test . >/dev/null || {
	echo "Image baut nicht – Details: scripts/test.sh oder docker build --progress=plain ."
	exit 1
}

cleanup() {
	for n in $(seq "$JOBS"); do docker rm -f "cr-t$n" "cr-pup$n" >/dev/null 2>&1; done
}
trap cleanup EXIT

# App als cr-t<N> auf Port 300<N> starten (IMAGE, optional VOLUME) und warten, bis /login antwortet.
start() {
	local n=$1 port=$((3000 + $1))
	docker rm -f "cr-t$n" >/dev/null 2>&1
	docker run -d --name "cr-t$n" -p "$port:3000" "${ENVS[@]}" -e "ORIGIN=http://localhost:$port" \
		${3:+-v "$3:/app/data"} "$2" >/dev/null
	# --max-time: Docker nimmt die Verbindung an, bevor die App lauscht – ohne Limit hängt curl ~30 s.
	for _ in $(seq 80); do
		[ "$(curl -s -o /dev/null -w "%{http_code}" --max-time 1 "http://localhost:$port/login")" = 200 ] && return
		sleep 0.25
	done
}

# Puppeteer-Container cr-pup<N> – bleibt für alle Skripte eines Arbeiters stehen.
pupstart() {
	docker rm -f "cr-pup$1" >/dev/null 2>&1
	docker run -d --name "cr-pup$1" --add-host=host.docker.internal:host-gateway \
		-v "$E2E/out:/out" -v "$E2E:/home/pptruser/t" -w /home/pptruser/t --entrypoint sleep "$PUPPETEER" infinity >/dev/null
}

# Skript NAME im Puppeteer-Container N ausführen → e2e/out/NAME.log, Ergebnis in e2e/out/NAME.status
pup() {
	local n=$1 name=$2 log=e2e/out/$2.log t0=$SECONDS
	shift 2
	docker exec -e "BASE=http://host.docker.internal:$((3000 + n))" "cr-pup$n" node "$name.cjs" "$@" >"$log" 2>&1
	local result=FEHLER
	grep -q "ALLE OK" "$log" && result="ALLE OK"
	echo "$result $((SECONDS - t0))s" >"e2e/out/$name.status"
}

# Ergebnis eines Skripts ausgeben; bei Fehlern die FAIL-Zeilen, das Ende des Logs und den Pfad.
report() {
	local name=$1 log=e2e/out/$1.log status
	status=$(cat "e2e/out/$name.status" 2>/dev/null || echo "FEHLER (nicht gelaufen)")
	echo "=== $name: $status"
	case $status in "ALLE OK"*) return 0 ;; esac
	grep -E "^FAIL" "$log" | head -15
	echo "--- Ende des Logs:"
	tail -n 20 "$log" | grep -vE "^(OK|FAIL) "
	echo "--- volles Log: $log"
	return 1
}

FAILED=0
if [ "${1:-}" = --upgrade ]; then
	name=$2 old=$3
	JOBS=1
	docker pull -q "$old" >/dev/null
	docker volume rm cr-up >/dev/null 2>&1
	pupstart 1
	start 1 "$old" cr-up && pup 1 "$name" seed && cp "e2e/out/$name.log" "e2e/out/$name-seed.log"
	report "$name" | sed "1s|^=== $name|=== $name seed ($old)|" || FAILED=1
	start 1 classroom-test cr-up && pup 1 "$name" check
	report "$name" | sed "1s|^=== $name|=== $name check (neu)|" || FAILED=1
	cleanup
	docker volume rm cr-up >/dev/null
	exit $FAILED
fi

scripts=(${*:-$ALL})
[ "${#scripts[@]}" -lt "$JOBS" ] && JOBS=${#scripts[@]}
for s in "${scripts[@]}"; do rm -f "e2e/out/$s.status"; done
t0=$SECONDS

# Warteschlange: jeder Arbeiter holt sich das nächste Skript, sobald er frei ist (mkdir als Sperre).
QUEUE=e2e/out/.queue
echo 0 >"$QUEUE"
rmdir "$QUEUE.lock" 2>/dev/null
next() {
	until mkdir "$QUEUE.lock" 2>/dev/null; do sleep 0.05; done
	local i
	i=$(cat "$QUEUE")
	echo $((i + 1)) >"$QUEUE"
	rmdir "$QUEUE.lock"
	echo "$i"
}

# Arbeiter N: Skript für Skript, jedes gegen eine frisch gestartete App.
worker() {
	local n=$1 i
	pupstart "$n"
	while i=$(next) && [ "$i" -lt "${#scripts[@]}" ]; do
		start "$n" classroom-test
		pup "$n" "${scripts[$i]}"
	done
}
for n in $(seq "$JOBS"); do worker "$n" & done
wait

for s in "${scripts[@]}"; do report "$s" || FAILED=1; done
echo "--- ${#scripts[@]} Skripte in $((SECONDS - t0))s ($JOBS parallel)"
exit $FAILED
