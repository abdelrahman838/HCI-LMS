import { ActivityItem, AdminUser, Course, STUDENT_PROGRAMS } from '../../models/admin.models';

// In-memory data used by MockAdminApi. Seeded deterministically so the UI looks the
// same on every reload. Delete this folder once the real backend is wired up.

export interface DbEnrollment {
  courseId: string;
  studentId: string;
  enrolledAt: string;
}

export interface MockDb {
  users: AdminUser[];
  courses: Course[];
  enrollments: DbEnrollment[];
  activity: ActivityItem[];
}

export const CURRENT_ADMIN_ID = 'a-1';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const ago = (ms: number) => new Date(now - ms).toISOString();
const daysAgo = (d: number) => ago(d * DAY);

/** Small deterministic PRNG (mulberry32) so seeds are stable between reloads. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = [
  'Omar', 'Nour', 'Ziad', 'Farida', 'Mohamed', 'Yasmin', 'Mariam', 'Salma', 'Youssef', 'Hana',
  'Ahmed', 'Karim', 'Laila', 'Mostafa', 'Habiba', 'Ali', 'Malak', 'Seif', 'Jana', 'Hassan',
];
const LAST = [
  'Khaled', 'Hassan', 'Emad', 'Sherif', 'Gamal', 'Ashraf', 'Adel', 'Ibrahim', 'Ali', 'Mostafa',
  'Tarek', 'Wael', 'Samir', 'Fathy', 'Nabil',
];

function email(name: string): string {
  return name.toLowerCase().replace(/^(dr|eng|ms)\.\s*/, '').replace(/\s+/g, '.') + '@uni.edu';
}

function seedUsers(rand: () => number): AdminUser[] {
  const users: AdminUser[] = [];

  // Admins
  const admins: [string, number][] = [['Nada Reda', 310], ['Tamer Fouad', 600], ['Rana Helmy', 420]];
  admins.forEach(([name, joined], i) =>
    users.push({
      id: `a-${i + 1}`, name, email: email(name), role: 'admin', status: 'active',
      coursesCount: null, joinedAt: daysAgo(joined), lastActiveAt: daysAgo(i === 0 ? 0 : 3),
    }),
  );

  // Instructors
  const instructors = [
    'Dr. Sara Mahmoud', 'Eng. Karim Nabil', 'Dr. Ahmed Fathy', 'Dr. Laila Samir', 'Dr. Hany Youssef',
    'Ms. Dina Farouk', 'Dr. Mona Adly', 'Eng. Sherif Lotfy', 'Dr. Heba Mansour',
  ];
  instructors.forEach((name, i) =>
    users.push({
      id: `i-${i + 1}`, name, email: email(name), role: 'instructor', status: i === 3 ? 'pending' : 'active',
      coursesCount: 0, joinedAt: i === 3 ? daysAgo(1) : daysAgo(80 + i * 9), lastActiveAt: i === 3 ? null : daysAgo(i % 3),
    }),
  );
  users.push({
    id: 'i-10', name: 'Eng. Mona Adly', email: 'mona.adly@uni.edu', role: 'instructor', status: 'pending',
    coursesCount: 0, joinedAt: daysAgo(2), lastActiveAt: null,
  });

  // Students — 300 combinations, a few pending / deactivated
  let n = 1001;
  for (const last of LAST) {
    for (const first of FIRST) {
      const name = `${first} ${last}`;
      const r = rand();
      const status = r < 0.025 ? 'deactivated' : 'active';
      users.push({
        id: `s-${n}`, name, email: email(name), role: 'student', status,
        coursesCount: 0, joinedAt: daysAgo(20 + Math.floor(rand() * 400)),
        lastActiveAt: status === 'active' ? daysAgo(Math.floor(rand() * 14)) : daysAgo(18 + Math.floor(rand() * 20)),
        year: 1 + Math.floor(rand() * 4),
        program: STUDENT_PROGRAMS[Math.floor(rand() * STUDENT_PROGRAMS.length)],
      });
      n++;
    }
  }

  // Figma pending students
  users.push(
    { id: 's-2001', name: 'Hana Mostafa Kamel', email: 'hana.mostafa@uni.edu', role: 'student', status: 'pending', coursesCount: 0, joinedAt: ago(2 * 3600 * 1000), lastActiveAt: null, year: 1, program: 'Computer Science' },
    { id: 's-2002', name: 'Ziad Emad Fawzy', email: 'ziad.emad.f@uni.edu', role: 'student', status: 'pending', coursesCount: 0, joinedAt: daysAgo(1), lastActiveAt: null, year: 1, program: 'Design' },
  );

  const karim = users.find((u) => u.name === 'Karim Wael');
  if (karim) {
    karim.status = 'deactivated';
    karim.lastActiveAt = daysAgo(18);
  }
  return users;
}

interface CourseSeed {
  title: string;
  code: string;
  category: string;
  instructor: number | null; // index into instructors i-1..i-9
  start: string;
  end: string;
  capacity: number;
  enrolled: number;
  status: Course['status'];
  openAssessment?: boolean;
  description: string;
}

const COURSE_SEEDS: CourseSeed[] = [
  { title: 'Data Structures & Algorithms', code: 'CS201', category: 'Computer Science', instructor: 1, start: '2026-09-20', end: '2027-01-10', capacity: 150, enrolled: 142, status: 'published', openAssessment: true, description: 'Learn how to organize data efficiently: arrays, linked lists, stacks, queues, trees, heaps and graphs.' },
  { title: 'UI/UX Design Fundamentals', code: 'DES110', category: 'Design', instructor: 2, start: '2026-09-20', end: '2027-01-10', capacity: 120, enrolled: 96, status: 'published', description: 'User research, wireframing, prototyping and usability testing.' },
  { title: 'Web Development with React', code: 'CS305', category: 'Web Development', instructor: 3, start: '2026-09-20', end: '2027-01-10', capacity: 220, enrolled: 210, status: 'published', description: 'Build modern single-page applications with React, hooks and REST APIs.' },
  { title: 'Database Systems', code: 'CS240', category: 'Computer Science', instructor: 4, start: '2027-02-07', end: '2027-06-01', capacity: 120, enrolled: 0, status: 'draft', description: 'Relational modelling, SQL, normalization, transactions and indexing.' },
  { title: 'Discrete Mathematics', code: 'MATH150', category: 'Mathematics', instructor: 5, start: '2027-02-01', end: '2027-06-05', capacity: 180, enrolled: 175, status: 'published', description: 'Logic, sets, combinatorics, relations and graph theory.' },
  { title: 'Technical Writing', code: 'ENG120', category: 'Humanities', instructor: 6, start: '2026-02-01', end: '2026-06-05', capacity: 100, enrolled: 88, status: 'archived', description: 'Writing clear documentation, reports and proposals.' },
  { title: 'Operating Systems', code: 'CS330', category: 'Computer Science', instructor: null, start: '2027-02-07', end: '2027-06-01', capacity: 140, enrolled: 0, status: 'draft', description: 'Processes, threads, scheduling, memory management and file systems.' },
  { title: 'Human-Computer Interaction', code: 'CS350', category: 'Design', instructor: 2, start: '2026-09-20', end: '2027-01-10', capacity: 90, enrolled: 74, status: 'published', description: 'Designing, prototyping and evaluating interactive systems.' },
  { title: 'Linear Algebra', code: 'MATH210', category: 'Mathematics', instructor: 5, start: '2026-09-20', end: '2027-01-10', capacity: 160, enrolled: 131, status: 'published', description: 'Vectors, matrices, linear transformations, eigenvalues.' },
  { title: 'Computer Networks', code: 'CS340', category: 'Computer Science', instructor: 8, start: '2026-09-20', end: '2027-01-10', capacity: 130, enrolled: 117, status: 'published', openAssessment: true, description: 'Layers, protocols, routing, TCP/IP and network security basics.' },
  { title: 'Software Engineering', code: 'CS360', category: 'Engineering', instructor: 9, start: '2026-09-20', end: '2027-01-10', capacity: 150, enrolled: 102, status: 'published', description: 'Requirements, design, testing and agile project delivery.' },
  { title: 'Intro to Business', code: 'BUS101', category: 'Business', instructor: 7, start: '2027-02-01', end: '2027-06-05', capacity: 200, enrolled: 0, status: 'draft', description: 'Foundations of management, marketing and finance.' },
  { title: 'Graphic Design Basics', code: 'DES101', category: 'Design', instructor: 6, start: '2026-02-01', end: '2026-06-05', capacity: 80, enrolled: 64, status: 'archived', description: 'Typography, color, layout and visual hierarchy.' },
  { title: 'Calculus I', code: 'MATH101', category: 'Mathematics', instructor: 5, start: '2026-02-01', end: '2026-06-05', capacity: 220, enrolled: 190, status: 'archived', description: 'Limits, derivatives and integrals.' },
];

export function createMockDb(): MockDb {
  const rand = rng(42);
  const users = seedUsers(rand);
  const activeStudents = users.filter((u) => u.role === 'student' && u.status === 'active');
  const enrollments: DbEnrollment[] = [];

  const courses: Course[] = COURSE_SEEDS.map((s, i) => {
    const id = `c-${i + 1}`;
    const instructor = s.instructor ? users.find((u) => u.id === `i-${s.instructor}`)! : null;
    // Pick distinct students for this course
    const pool = [...activeStudents];
    for (let k = 0; k < s.enrolled && pool.length; k++) {
      const idx = Math.floor(rand() * pool.length);
      const [student] = pool.splice(idx, 1);
      enrollments.push({ courseId: id, studentId: student.id, enrolledAt: daysAgo(40 + Math.floor(rand() * 20)) });
    }
    return {
      id, title: s.title, code: s.code, category: s.category,
      instructor: instructor ? { id: instructor.id, name: instructor.name } : null,
      description: s.description, startDate: s.start, endDate: s.end, capacity: s.capacity,
      enrolledCount: s.enrolled, status: s.status, coverImageUrl: null,
      hasOpenAssessment: !!s.openAssessment, updatedAt: daysAgo(2 + i), updatedBy: instructor?.name ?? 'Nada Reda',
    };
  });

  const activity: ActivityItem[] = [
    { id: 'act-1', type: 'course_created', actorName: 'Dr. Laila Samir', message: 'Dr. Laila Samir created the course "Database Systems"', createdAt: ago(10 * 60 * 1000) },
    { id: 'act-2', type: 'enrolled', actorName: 'Nada Reda', message: 'You enrolled 42 students in CS201 · Data Structures', createdAt: ago(3600 * 1000) },
    { id: 'act-3', type: 'user_deactivated', actorName: 'Nada Reda', message: "Karim Wael's account was deactivated by Nada Reda", createdAt: daysAgo(1) },
    { id: 'act-4', type: 'course_archived', actorName: 'Nada Reda', message: 'Course "Technical Writing" was archived', createdAt: daysAgo(3) },
  ];

  const db: MockDb = { users, courses, enrollments, activity };
  recountUserCourses(db);
  return db;
}

/** Keeps AdminUser.coursesCount in sync with enrollments / teaching assignments. */
export function recountUserCourses(db: MockDb): void {
  const counts = new Map<string, number>();
  for (const e of db.enrollments) counts.set(e.studentId, (counts.get(e.studentId) ?? 0) + 1);
  for (const c of db.courses) {
    if (c.instructor && c.status !== 'archived') counts.set(c.instructor.id, (counts.get(c.instructor.id) ?? 0) + 1);
  }
  for (const u of db.users) {
    if (u.role === 'admin') u.coursesCount = null;
    else if (u.status === 'pending') u.coursesCount = null;
    else u.coursesCount = counts.get(u.id) ?? 0;
  }
  for (const c of db.courses) {
    c.enrolledCount = db.enrollments.filter((e) => e.courseId === c.id).length;
  }
}
