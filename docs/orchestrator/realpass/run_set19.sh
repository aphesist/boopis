#!/usr/bin/env bash
# build 19: the whole set (run_set.sh) with each run's home removed at its end, the primary on the quietest box, then the extras,
# Test again at 0.5/2/3.5/6 s after Done (each then relaunched), the Settings add v2, and press-everything three more times
R=/tmp/claude-0/s/195936416478/scratchpad/realapp; A="$1"; P="$2"
export PASS_CLEAN=1
t0=$(date +%s); while [ $(( $(date +%s) - t0 )) -lt 1200 ]; do python3 -c "import sys; sys.exit(0 if float(open('/proc/loadavg').read().split()[0])<2.5 else 1)" && break; sleep 20; done
echo "start at load $(cut -d' ' -f1-3 /proc/loadavg) $(date -u +%T)"
$R/run_set.sh "$A" "$P"
run() { local v="$1"; shift; uptime > $R/pass/$P-$v.load; timeout 2400 python3 -I $R/pass2.py $A --out $R/pass/$P-$v "$@" > $R/pass/$P-$v.out 2>&1; uptime >> $R/pass/$P-$v.load; echo "$v done $(date -u +%T)"; }
run chatkeep --rest-centre --try primary --no-change --chat-keep2 & sleep 30; run connector --rest-centre --try primary --no-change --conn-check & wait
run quiet --rest-centre --try primary --no-change --plain --quiet-check & sleep 30; run dock --rest-centre --try primary --no-change --plain --dock-first & wait
PASS_SMALL_DATA_MB=150 run diskfull --disk-full
run retest05 --rest-centre --try primary --no-change --retest-at 0.5 & sleep 45; run retest2 --rest-centre --try primary --no-change --retest-at 2 & wait
run retest35 --rest-centre --try primary --no-change --retest-at 3.5 & sleep 45; run retest6 --rest-centre --try primary --no-change --retest-at 6 & wait
PASS_FPS=30 run settings --rest-centre --try primary --no-change --plain --settings-add2
run poke1 --poke --name typed --greet what --try other --no-change & sleep 30; run poke2 --poke --name typed --greet what --try other --no-change & wait
run poke3 --poke --name typed --greet what --try other --no-change
df -h / | tail -1; echo all-done
