#!/bin/bash
# the engine's CLI and the plugin's import, on a finished home with no gateway: cli_bench.sh <root> <label>
R=$1; D=$R/d/dev.aphesist.boopis; RT=$(ls -d $D/runtime/0*); PY=$(ls $RT/tools/python-*/bin/python3|head -1)
E=(env -i PATH=/usr/bin:/bin HOME=$R/home HERMES_HOME=$D/engine XDG_CACHE_HOME=$R/home/.cache HERMES_DISABLE_LAZY_INSTALLS=1)
echo "== $2 $(date -u +%T) load $(cut -d' ' -f1-3 /proc/loadavg)"
t() { local n="$1"; shift; for i in 1 2 3 4 5; do /usr/bin/env bash -c 'TIMEFORMAT="%R wall %U user"; time "$@" >/dev/null 2>&1' _ "$@"; done 2>&1 | sort -n | awk -v n="$n" '{w[NR]=$1;u[NR]=$3} END{printf "%-46s wall min %.2f med %.2f max %.2f  user med %.2f\n",n,w[1],w[3],w[NR],u[3]}'; }
t "hermes --version" "${E[@]}" $RT/bin/hermes --version
t "hermes config get --json model.default" "${E[@]}" $RT/bin/hermes config get --json model.default
t "hermes plugins list --json" "${E[@]}" $RT/bin/hermes plugins list --json
t "bare python -c pass" "${E[@]}" $PY -c pass
cat > $R/imp.py <<'P'
import sys, time, importlib.util, os
d = os.path.join(os.environ["HERMES_HOME"], "plugins", "boopis"); n0 = len(sys.modules); t = time.perf_counter()
s = importlib.util.spec_from_file_location("hermes_plugins_boopis", d + "/__init__.py", submodule_search_locations=[d]); m = importlib.util.module_from_spec(s); sys.modules[s.name] = m; s.loader.exec_module(m)
print(f"{1000*(time.perf_counter()-t):.0f} ms, {len(sys.modules)-n0} modules, {sum(k.startswith('hermes_plugins_boopis') for k in sys.modules)} of boopis")
P
for i in 1 2 3 4 5; do "${E[@]}" PYTHONPATH=$RT/hermes-agent:$RT/venv/lib/python3.14/site-packages PYTHONPYCACHEPREFIX=$R/home/.cache/hermes-pycache $PY -P $R/imp.py; done
