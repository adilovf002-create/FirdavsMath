CREATE TABLE lessons (
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE, day TEXT NOT NULL,
  num INTEGER, cw TEXT NOT NULL DEFAULT '', hw TEXT NOT NULL DEFAULT '', cw_max INTEGER, hw_max INTEGER,
  PRIMARY KEY (group_id, day));
CREATE TABLE grades (
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cw','hw')), score INTEGER NOT NULL,
  PRIMARY KEY (student_id, day, kind));
CREATE INDEX grades_day ON grades(day);
