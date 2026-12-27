CREATE TABLE teachers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  salt TEXT NOT NULL, pass TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL);
CREATE TABLE groups (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE,
  teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
  days TEXT NOT NULL DEFAULT '[]', time TEXT NOT NULL DEFAULT '', day_times TEXT NOT NULL DEFAULT '{}');
CREATE TABLE students (
  id INTEGER PRIMARY KEY, last_name TEXT NOT NULL DEFAULT '', first_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '', group_id INTEGER NOT NULL REFERENCES groups(id),
  fee INTEGER NOT NULL DEFAULT 0, joined TEXT NOT NULL DEFAULT '', archived INTEGER NOT NULL DEFAULT 0);
CREATE INDEX students_group ON students(group_id, archived);
CREATE TABLE attendance (
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, day TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('k','l','v','y')), PRIMARY KEY (student_id, day));
CREATE INDEX attendance_day ON attendance(day);
CREATE TABLE activity (
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, day TEXT NOT NULL,
  value TEXT NOT NULL CHECK (value IN ('ha','yoq')), PRIMARY KEY (student_id, day));
CREATE TABLE payments (
  id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  month TEXT NOT NULL, amount INTEGER NOT NULL CHECK (amount > 0), day TEXT NOT NULL,
  teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL);
CREATE INDEX payments_month ON payments(month, student_id);
CREATE TABLE coins (
  id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  n INTEGER NOT NULL, day TEXT NOT NULL, auto_key TEXT UNIQUE, reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL);
CREATE INDEX coins_student_day ON coins(student_id, day);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- Parolni taxmin qilishga qarshi: xato urinishlar
CREATE TABLE attempts (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX attempts_key ON attempts(key, at);
