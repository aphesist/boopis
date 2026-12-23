#!/usr/bin/env bash
# the whole set on one build: run_set.sh <AppRun> <prefix> [old AppRun for the upgrade]
R=/tmp/claude-0/s/195936416478/scratchpad/realapp; A="$1"; P="$2"; OLD="${3:-$R/shots/build9/appimage-boopis_0.1.10_amd64/squashfs-root/AppRun}"
run() { local v="$1"; shift; uptime > $R/pass/$P-$v.load; timeout 2400 python3 -I $R/pass2.py "$A" --out $R/pass/$P-$v "$@" > $R/pass/$P-$v.out 2>&1; uptime >> $R/pass/$P-$v.load; python3 -I $R/strips.py $R/pass/$P-$v > /dev/null 2>&1; echo "$v done $(date -u +%T)"; }
# the primary recording first, alone, at 30 fps, with the motion windows
uptime > $R/pass/$P-primary.load; PASS_FPS=30 timeout 2400 python3 -I $R/pass2.py "$A" --out $R/pass/$P-primary --rest-centre --try primary --no-change --relaunch > $R/pass/$P-primary.out 2>&1; uptime >> $R/pass/$P-primary.load
python3 -I $R/motion_windows.py $R/pass/$P-primary > $R/pass/$P-primary/motion-summary.json 2>&1; python3 -I $R/strips.py $R/pass/$P-primary > /dev/null 2>&1; echo "primary done $(date -u +%T)"
timeout 900 python3 -I $R/launches.py "$A" $R/pass/$P-launches 6 > $R/pass/$P-launches.out 2>&1; echo "launches done $(date -u +%T)"
run poke --poke --name typed --greet what --try other --no-change & sleep 30; run changeit --try skip & wait
run container-ready --place here --docker 15 --plain --linger 40 & sleep 30; run container-slow --place here --docker 110 --plain --linger 200 & wait
run retry --fail-enable 2 --plain & sleep 30; run wayout --fail-enable 1 --way-out --plain --relaunch & wait
run replay-quit --plain --try skip --replay --replay-quit & sleep 30; run quit-tour --plain --try skip --quit-at-beat 2 --resume pickup & wait
uptime > $R/pass/$P-upgrade9.load; timeout 2400 python3 -I $R/upgrade2.py "$OLD" "$A" --out $R/pass/$P-upgrade9 --plain --relaunch > $R/pass/$P-upgrade9.out 2>&1; echo "upgrade9 done $(date -u +%T)"
