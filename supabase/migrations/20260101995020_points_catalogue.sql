-- M2k.1 the points catalogue: the activities of the board document "СИСТЕМА ЗА ТОЧКУВАНЕ НА БРАТЯ" (official
-- activities count double: total = official × 2 + unofficial), without "giving time, money or resources" (owner answer
-- Q4: donations of any kind are never scored), and the two hidden rows that never show in the activity list: `discretion` (the MC's own awards, 1 to 30) and
-- `exceptional` (the four-way credits, 1 to 50); both carry their points on the entry, ×1.
-- The TypeScript list apps/member/src/domain/rules/points.ts holds the same rows; points.catalogue.test.ts reads the rows
-- between the markers below.

insert into app.points_catalogue_versions (version, effective_from, changed_by, reason)
values (1, date '2026-01-01', null, 'The board document, without donations (owner 2026-12-28).');

-- points_catalogue:begin
insert into app.points_categories (code, name_bg, name_en, base_points, official, source, event_activity, sort_order) values
  ('ritual', 'Присъствие на ритуал (официално събрание)', 'Attending a ritual (official meeting)', 30, true, 'auto', 'ritual', 1),
  ('national_event', 'Присъствие на национално събитие', 'Attending a national event', 20, true, 'auto', null, 2),
  ('rehearsal', 'Присъствие на репетиция', 'Attending a rehearsal', 15, true, 'auto', 'rehearsal', 3),
  ('sports', 'Присъствие на спортно събитие', 'Attending a sports event', 10, false, 'auto', 'sports', 4),
  ('mason_meeting', 'Неформална среща с масон', 'Informal meeting with a Mason', 12, false, 'auto', 'mason_meeting', 5),
  ('informal_event', 'Други неформални събития (празненства, Ден на образованието и др.)', 'Other informal events (celebrations, Education Day, etc.)', 5, false, 'auto', 'informal_event', 6),
  ('brotherly_dinner', 'Братска вечеря', 'Brotherly dinner', 5, false, 'auto', 'brotherly_dinner', 7),
  ('organise_event', 'Организиране на събитие', 'Organising an event', 20, false, 'recorded', null, 8),
  ('project', 'Разработване на проект или инициатива', 'Developing a project or initiative', 25, false, 'recorded', null, 9),
  ('logistics', 'Логистична помощ (подготовка на залата, материали)', 'Logistics help (preparing the hall, materials)', 10, false, 'recorded', null, 10),
  ('presentation', 'Презентация или лекция', 'Giving a presentation or lecture', 15, false, 'recorded', null, 11),
  ('training', 'Участие в обучения', 'Taking part in training courses or events', 10, false, 'auto', 'training', 12),
  ('training_material', 'Подготовка на обучителни материали или символична презентация', 'Preparing training materials or a symbolic presentation', 15, false, 'recorded', null, 13),
  ('mentoring', 'Наставничество на нов брат', 'Mentoring a new brother', 20, false, 'recorded', null, 14),
  ('candidate_prep', 'Помощ при подготовка на кандидат за втора степен', 'Helping prepare a candidate for the second degree', 15, false, 'recorded', null, 15),
  ('brotherly_support', 'Братска подкрепа или помощ', 'Acts of brotherly support or help', 10, false, 'recorded', null, 16),
  ('positive_image', 'Действия за положителния образ на обителта', 'Actions that promote the chapter''s positive image', 15, false, 'recorded', null, 17),
  ('discretion', 'По преценка на Главния Съветник', 'At the Master Councilor''s discretion', 1, false, 'recorded', null, 98),
  ('exceptional', 'Изключителни точки (одобрени от четиримата)', 'Exceptional credit (approved by all four)', 1, false, 'recorded', null, 99);
-- points_catalogue:end
