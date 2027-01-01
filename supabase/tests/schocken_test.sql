-- Schocken: gleicher Wurf, gleich viele Würfe → nachgelegt gewinnt (Migration 0040)
\set QUIET on
create or replace function public.t_schock(p_dice jsonb, p_rolls int[]) returns text language plpgsql as $$
declare g uuid; ord jsonb; res jsonb := '{}'; i int; l jsonb; w text; v text;
begin
  perform match_as('00000000-0000-0000-0000-0000000000f1');
  g := match_create('schocken', 'live', '{}', array['00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f3']::uuid[]);
  select state->'round'->'order' into ord from matches where id = g;
  for i in 0..2 loop
    res := res || jsonb_build_object(ord->>i, schocken_hand(array(select jsonb_array_elements_text(p_dice->i)::int)) || jsonb_build_object('dice', p_dice->i, 'rolls', p_rolls[i + 1]));
  end loop;
  update matches set state = jsonb_set(state, '{round,results}', res) where id = g;
  perform schocken_settle(g);
  select state->'last' into l from matches where id = g;
  delete from matches where id = g;
  for i in 0..2 loop if ord->>i = l->>'winner' then w := i; end if; if ord->>i = l->>'loser' then v := i; end if; end loop;
  return w || v;
end $$;
-- Ergebnis = Platz des Siegers + Platz des Verlierers in der Reihenfolge
select t_assert(t_schock('[[5,1,1],[5,1,1],[6,5,3]]', '{2,2,2}') = '12', 'nachgelegt gewinnt');
select t_assert(t_schock('[[5,1,1],[5,1,1],[6,5,3]]', '{1,2,2}') = '02', 'weniger Würfe schlägt nachgelegt');
select t_assert(t_schock('[[5,1,1],[5,1,1],[5,1,1]]', '{2,2,2}') = '20', 'alle gleich: letzter gewinnt, erster verliert');
select t_assert(t_schock('[[6,5,3],[5,1,1],[6,5,3]]', '{2,2,2}') = '10', 'gleich schlecht: Vorleger verliert');
select t_assert(t_schock('[[6,5,3],[5,1,1],[6,5,3]]', '{1,2,2}') = '12', 'gleich schlecht: mehr Würfe verliert');
