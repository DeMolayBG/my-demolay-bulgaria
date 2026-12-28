-- M2k.5 brothers' points: the golden rules. The cycle and the week of a date in a term starting 2026-09-01 (weeks of 7
-- days from the term start; 13-week cycles of 12 execution weeks and a review week; the days after week 52 belong to
-- cycle 4, week 13) and the points of each activity (official ×2) must read exactly like
-- supabase/fixtures/points-rules.golden.json; apps/member/src/domain/rules/points.test.ts reads the same file.
-- (A vitest in supabase/ checks that the literal below equals the fixture.)
begin;
select plan(1);
select is(
  jsonb_build_object(
    'termStart', '2026-09-01',
    'cycles', (select jsonb_agg(jsonb_build_object('on', d, 'cycle', internal.points_cycle('2026-09-01', d), 'week', internal.points_cycle_week('2026-09-01', d)) order by d)
                 from unnest(array['2026-08-31','2026-09-01','2026-09-07','2026-09-08','2026-11-23','2026-11-30','2026-12-01','2027-02-22',
                                   '2027-03-01','2027-05-31','2027-06-01','2027-08-23','2027-08-30','2027-08-31','2027-09-15']::date[]) d),
    'points', (select jsonb_object_agg(code, base_points * case when official then 2 else 1 end) from app.points_categories
                where code not in ('discretion', 'exceptional'))),
  $golden${"cycles": [{"on": "2026-08-31", "week": 1, "cycle": 1}, {"on": "2026-09-01", "week": 1, "cycle": 1}, {"on": "2026-09-07", "week": 1, "cycle": 1}, {"on": "2026-09-08", "week": 2, "cycle": 1}, {"on": "2026-11-23", "week": 12, "cycle": 1}, {"on": "2026-11-30", "week": 13, "cycle": 1}, {"on": "2026-12-01", "week": 1, "cycle": 2}, {"on": "2027-02-22", "week": 12, "cycle": 2}, {"on": "2027-03-01", "week": 13, "cycle": 2}, {"on": "2027-05-31", "week": 13, "cycle": 3}, {"on": "2027-06-01", "week": 1, "cycle": 4}, {"on": "2027-08-23", "week": 12, "cycle": 4}, {"on": "2027-08-30", "week": 13, "cycle": 4}, {"on": "2027-08-31", "week": 13, "cycle": 4}, {"on": "2027-09-15", "week": 13, "cycle": 4}], "points": {"ritual": 60, "sports": 10, "project": 25, "training": 10, "logistics": 10, "mentoring": 20, "rehearsal": 30, "presentation": 15, "mason_meeting": 12, "candidate_prep": 15, "informal_event": 5, "national_event": 40, "organise_event": 20, "positive_image": 15, "brotherly_dinner": 5, "brotherly_support": 10, "training_material": 15}, "termStart": "2026-09-01"}$golden$::jsonb,
  'the cycles and the points match the golden file');
select * from finish();
rollback;
