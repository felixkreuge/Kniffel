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
node -e '
const v = require("./src/lib/vectors6.json");
console.log("do $t$ begin");
for (const x of v) console.log(`if public.kniffel6_score(array[${x.dice}], ${"$c$"+x.cat+"$c$"}) <> ${x.expected} then raise exception $e$6er-Vektor falsch: ${x.cat} ${x.dice}$e$; end if;`);
console.log("end $t$;");' > "$WORK/vectors6.sql"
$P -f "$WORK/vectors6.sql"
node -e '
const v = require("./src/lib/vectors6v2.json");
console.log("do $t$ begin");
for (const x of v) console.log(`if public.kniffel6_score2(array[${x.dice}], ${"$c$"+x.cat+"$c$"}) <> ${x.expected} then raise exception $e$6er-v2-Vektor falsch: ${x.cat} ${x.dice}$e$; end if;`);
console.log("end $t$;");' > "$WORK/vectors6v2.sql"
$P -f "$WORK/vectors6v2.sql"
echo "✓ $(node -e 'console.log(require("./src/lib/vectors6v2.json").length)') 6er-Vektoren (Regeln v2) identisch zu TypeScript"
node -e '
const v = require("./src/lib/vectors6v3.json");
console.log("do $t$ begin");
for (const x of v) console.log(`if public.kniffel6_score3(array[${x.dice}], ${"$c$"+x.cat+"$c$"}) <> ${x.expected} then raise exception $e$6er-v3-Vektor falsch: ${x.cat} ${x.dice}$e$; end if;`);
console.log("end $t$;");' > "$WORK/vectors6v3.sql"
$P -f "$WORK/vectors6v3.sql"
echo "✓ $(node -e 'console.log(require("./src/lib/vectors6v3.json").length)') 6er-Vektoren (Regeln v3) identisch zu TypeScript"
node -e '
const v = require("./src/lib/vectors6v5.json");
console.log("do $t$ begin");
for (const x of v) console.log(`if public.kniffel6_score5(array[${x.dice}], ${"$c$"+x.cat+"$c$"}) <> ${x.expected} then raise exception $e$6er-v5-Vektor falsch: ${x.cat} ${x.dice}$e$; end if;`);
console.log("end $t$;");' > "$WORK/vectors6v5.sql"
$P -f "$WORK/vectors6v5.sql"
echo "✓ $(node -e 'console.log(require("./src/lib/vectors6v5.json").length)') 6er-Vektoren (Regeln v5) identisch zu TypeScript"
node -e '
const v = require("./src/lib/vectors6v6.json");
console.log("do $t$ begin");
for (const x of v) console.log(`if public.kniffel6_score6(array[${x.dice}], ${"$c$"+x.cat+"$c$"}) <> ${x.expected} then raise exception $e$6er-v6-Vektor falsch: ${x.cat} ${x.dice}$e$; end if;`);
console.log("end $t$;");' > "$WORK/vectors6v6.sql"
$P -f "$WORK/vectors6v6.sql"
echo "✓ $(node -e 'console.log(require("./src/lib/vectors6v6.json").length)') 6er-Vektoren (Regeln v6) identisch zu TypeScript"
echo "✓ $(node -e 'console.log(require("./src/lib/vectors6.json").length)') 6er-Vektoren identisch zu TypeScript"
echo "✓ $(node -e 'console.log(require("./src/lib/vectors.json").length)') Regel-Vektoren identisch zu TypeScript"
node -e '
const v = require("./src/games/vectors-saal.json");
const q = (x) => "$q$" + x + "$q$";
console.log("do $t$ begin");
for (const x of v.schocken) console.log(`if public.schocken_hand(array[${x.d}]) <> ${q(JSON.stringify(x.hand))}::jsonb then raise exception $e$Schocken-Vektor falsch: ${x.d}$e$; end if;`);
for (const x of v.mmPoints) console.log(`if public.mm_points(${x.c}) <> ${x.p} then raise exception $e$Mau-Mau-Punkte falsch: ${x.c}$e$; end if;`);
for (const x of v.slfNorm) console.log(`if public.slf_norm(${q(x.t)}) <> ${q(x.norm)} or public.slf_first(${q(x.t)}) <> ${q(x.first)} then raise exception $e$SLF-Normalisierung falsch: ${x.t}$e$; end if;`);
console.log("end $t$;");
// SLF-Punkte: über eine echte Partie-Wertung (slf_score) mit erfundenen Spielern
v.slfScore.forEach((x, i) => console.log(`select public.t_slf_vec(${q(JSON.stringify(x))}::jsonb, ${i});`));
console.log("delete from public.matches where created_by in (select id from auth.users where email like $$vec%$$); delete from auth.users where email like $$vec%$$;");
' > "$WORK/saal_vectors.sql"
$P -f supabase/tests/saal_vec_helper.sql
$P -f "$WORK/saal_vectors.sql" >/dev/null
echo "✓ $(node -e 'const v=require("./src/games/vectors-saal.json");console.log(v.schocken.length+v.mmPoints.length+v.slfNorm.length+v.slfScore.length)') Saal-Vektoren identisch zu TypeScript"
$P -f supabase/tests/game_test.sql >/dev/null
echo "✓ Spiellogik-Tests bestanden"
$P -f supabase/tests/kniffel6_test.sql >/dev/null
echo "✓ 6er-Kniffel- und Zettel-Tests bestanden"
$P -f supabase/tests/zettel_test.sql >/dev/null
echo "✓ Regeln v2 und geteilte Zettel bestanden"
$P -f supabase/tests/push_test.sql >/dev/null
echo "✓ Push- und Freunde-Tests bestanden"
$P -f supabase/tests/testaccounts_test.sql >/dev/null
echo "✓ Testaccounts-Reset bestanden"
$P -f supabase/tests/name_test.sql >/dev/null
echo "✓ Name ändern und Aufräumen bestanden"
$P -f supabase/tests/coins_test.sql >/dev/null
node -e 'console.log("do $t$ begin if coin_rules() <> $q$" + JSON.stringify(require("./src/lib/rewards.json")) + "$q$::jsonb then raise exception $e$rewards.json passt nicht zu coin_rules()$e$; end if; end $t$;")' > "$WORK/rewards.sql"
$P -f "$WORK/rewards.sql"
echo "✓ Jackpot und Coins bestanden"
$P -f supabase/tests/elfmeter_test.sql >/dev/null
node -e 'console.log("do $t$ begin if penalty_rules() <> $q$" + JSON.stringify(require("./src/pages/casino/elfmeter/rules.json")) + "$q$::jsonb then raise exception $e$rules.json passt nicht zu penalty_rules()$e$; end if; end $t$;")' > "$WORK/penalty.sql"
$P -f "$WORK/penalty.sql"
echo "✓ Elfmeterschießen bestanden"
$P -f supabase/tests/live_test.sql >/dev/null
echo "✓ Live-Kanal bestanden"
$P -f supabase/tests/chat_test.sql >/dev/null
echo "✓ Gruppenchat bestanden"
$P -f supabase/tests/match_test.sql >/dev/null
echo "✓ Spielesaal-Tests bestanden"
$P -f supabase/tests/ships_test.sql >/dev/null
echo "✓ Schiffe-Extras bestanden"
$P -f supabase/tests/seeschlacht_test.sql >/dev/null
echo "✓ Seeschlacht bestanden"
$P -f supabase/tests/schocken_test.sql >/dev/null
echo "✓ Schocken (nachgelegt) bestanden"
$P -f supabase/tests/halten_test.sql >/dev/null
echo "✓ Gehaltene Würfel bleiben liegen"
node -e '
const v = require("./src/games/poker/vectors.json");
console.log("do $t$ begin");
for (const x of v) console.log(`if public.poker_score(array[${x.c}]) <> ${x.s} then raise exception $e$Poker-Vektor falsch: ${x.c}$e$; end if;`);
console.log("end $t$;");' > "$WORK/poker_vectors.sql"
$P -f "$WORK/poker_vectors.sql"
echo "✓ $(node -e 'console.log(require("./src/games/poker/vectors.json").length)') Poker-Vektoren identisch zu TypeScript"
$P -t -A -f supabase/tests/poker_test.sql | sed -n '/^Poker/p' | sed 's/^/  /'
echo "✓ Poker-Tests bestanden"
$P -t -A -f supabase/tests/fundament_test.sql | sed -n '/^{/p' | sed 's/^/  Balancing: /'
echo "✓ Fundament-Tests bestanden (Registry, Not-Aus, Bots, Protokoll, Statistik)"
if [ -n "${EXTRA_SQL:-}" ]; then $P -f "$EXTRA_SQL"; fi
