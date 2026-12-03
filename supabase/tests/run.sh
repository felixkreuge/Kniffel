#!/usr/bin/env bash
# Startet eine Wegwerf-Postgres-Instanz und testet Schema + Spiellogik.
set -euo pipefail
cd "$(dirname "$0")/../.."
PGBIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
WORK="${TMPDIR:-/tmp}/kniffel-pgtest"
PORT=55432
"$PGBIN/pg_ctl" -D "$WORK/data" stop -m fast >/dev/null 2>&1 || runuser -u postgres -- "$PGBIN/pg_ctl" -D "$WORK/data" stop -m fast >/dev/null 2>&1 || true
rm -rf -- "${WORK:?}/data"
mkdir -p "$WORK"
RUNAS=""
if [ "$(id -u)" = "0" ]; then chown -R postgres "$WORK"; RUNAS="runuser -u postgres --"; fi
$RUNAS "$PGBIN/initdb" -D "$WORK/data" -U postgres -E UTF8 --locale=C.UTF-8 >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK" -l "$WORK/log" start >/dev/null
stop() { $RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" stop -m fast >/dev/null 2>&1 || true; }
trap stop EXIT
P="psql -h $WORK -p $PORT -U postgres -v ON_ERROR_STOP=1 -q"
$P -f supabase/tests/mock_supabase.sql
for f in supabase/migrations/*.sql; do $P -f "$f"; done
# Migration muss mehrfach ausführbar sein
for f in supabase/migrations/*.sql; do $P -f "$f"; done
node -e '
const v = require("./src/lib/vectors.json");
console.log("do $t$ begin");
for (const x of v) console.log(`if public.kniffel_score(array[${x.dice}], ${"$c$"+x.cat+"$c$"}, ${x.joker}) <> ${x.expected} then raise exception $e$Vektor falsch: ${x.cat} ${x.dice} joker=${x.joker}$e$; end if;`);
console.log("end $t$;");' > "$WORK/vectors.sql"
$P -f "$WORK/vectors.sql"
echo "✓ $(node -e 'console.log(require("./src/lib/vectors.json").length)') Regel-Vektoren identisch zu TypeScript"
$P -f supabase/tests/game_test.sql >/dev/null
echo "✓ Spiellogik-Tests bestanden"
$P -f supabase/tests/match_test.sql >/dev/null
echo "✓ Spielesaal-Tests bestanden"
if [ -n "${EXTRA_SQL:-}" ]; then $P -f "$EXTRA_SQL"; fi
