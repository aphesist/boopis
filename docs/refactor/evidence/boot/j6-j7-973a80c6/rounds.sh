#!/bin/bash
U=${REPO:?the repository}/apps/desktop/ui; S=${S:?a scratch folder}
cd $U
for r in $(seq 1 12); do
  if [ $((r % 2)) = 1 ]; then order="base head"; else order="head base"; fi
  for side in $order; do
    d=$S/ab9/$side-$r; mkdir -p $d
    l0=$(cut -d' ' -f1 /proc/loadavg)
    timeout 1500 node tests/perf/run.mjs --scenarios j6,j7 --engines chromium --passes timing --repeat 1 --variants baseline --out $d/journeys-chromium.json --dist $S/dist-$side > $d/run.txt 2>&1
    echo "$r $side $? load $l0 $(cut -d' ' -f1 /proc/loadavg)"
  done
done
echo ALL DONE
