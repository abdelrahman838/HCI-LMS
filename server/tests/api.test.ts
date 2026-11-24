/* eslint-disable @typescript-eslint/no-explicit-any */
// End-to-end API test: `npm run test:api` (from the server folder)
//
// 1. Builds a SEPARATE database "<your db>_test" (your real data is never touched),
//    applies the schema and the seed data.
// 2. Starts the API in-process on a random port.
// 3. Calls every endpoint — happy paths and the error cases from the Figma specs —
//    and checks status codes and key response values.
// 4. Lists every route registered in the server and FAILS if any was never called.
import { execSync } from 'child_process';
import path from 'path';
import { AddressInfo } from 'net';
import dotenv from 'dotenv';

dotenv.config({ path: path.join(__dirname, '../.env') });

// ── 0. Point everything at the test database BEFORE the app is imported ──────
const realUrl = process.env.DATABASE_URL;
if (!realUrl) throw new Error('DATABASE_URL is not set in server/.env');
const u = new URL(realUrl);
u.pathname = `/${u.pathname.replace(/^\//, '')}_test`;
process.env.DATABASE_URL = u.toString();
process.env.UPLOAD_DIR = path.join(__dirname, '../uploads-test');

const sh = (cmd: string) =>
    execSync(cmd, { cwd: path.join(__dirname, '..'), env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });

// ── Tiny test harness ────────────────────────────────────────────────────────
let BASE = '';
let pass = 0;
let fail = 0;
const failures: string[] = [];
const hits: { method: string; path: string }[] = [];
const emails: string[] = [];

function check(cond: unknown, what: string) {
    if (cond) {
        pass++;
        console.log(`  ✔ ${what}`);
    } else {
        fail++;
        failures.push(what);
        console.log(`  ✘ ${what}`);
    }
}

async function call(
    name: string,
    method: string,
    p: string,
    opts: { token?: string; body?: unknown; expect?: number | number[]; raw?: boolean; form?: FormData } = {}
): Promise<any> {
    const headers: Record<string, string> = {};
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    let payload: any;
    if (opts.form) payload = opts.form;
    else if (opts.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(opts.body);
    }
    const res = await fetch(BASE + p, { method, headers, body: payload });
    hits.push({ method, path: p.split('?')[0] });
    const ct = res.headers.get('content-type') ?? '';
    const data = opts.raw ? await res.arrayBuffer() : ct.includes('json') ? await res.json() : await res.text();
    const expect = opts.expect ?? 200;
    const ok = (Array.isArray(expect) ? expect : [expect]).includes(res.status);
    if (ok) pass++;
    else {
        fail++;
        failures.push(`${method} ${p} — ${name}: got ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
    }
    console.log(`${ok ? '✔' : '✘'} ${res.status} ${method} ${p} — ${name}${ok ? '' : ' ' + JSON.stringify(data).slice(0, 300)}`);
    return data;
}

const IDS = {
    cs201: '20000000-0000-0000-0000-000000000001',
    des105: '20000000-0000-0000-0000-000000000002',
    lesson1: '30000000-0000-0000-0000-000000000001',
    lesson3: '30000000-0000-0000-0000-000000000003',
    assignment1: '40000000-0000-0000-0000-000000000001',
    quiz1: '50000000-0000-0000-0000-000000000001',
    subKarim: '41000000-0000-0000-0000-000000000002',
    admin: '10000000-0000-0000-0000-000000000001',
    sara: '10000000-0000-0000-0000-000000000002',
    mariam: '10000000-0000-0000-0000-000000000003',
    karim: '10000000-0000-0000-0000-000000000004',
    pendingStudent: '10000000-0000-0000-0000-000000000005',
    pendingInstructor: '10000000-0000-0000-0000-000000000006',
};
const DAY = 864e5;
const pdf = (name: string) => {
    const fd = new FormData();
    fd.append('file', new Blob(['%PDF-1.4 test file'], { type: 'application/pdf' }), name);
    return fd;
};

async function run() {
    const PW = 'Edura123';
    const login = async (email: string) =>
        (await call(`login ${email}`, 'POST', '/api/auth/login', { body: { email, password: PW } })).token as string;

    // ── Auth (A1–A4) ──────────────────────────────────────────────────────────
    console.log('\n── Auth');
    await call('health', 'GET', '/api/health');
    await call('wrong password → 401', 'POST', '/api/auth/login', { body: { email: 'admin@uni.edu', password: 'nope' }, expect: 401 });
    const loginRes = await call('login admin', 'POST', '/api/auth/login', { body: { email: 'admin@uni.edu', password: PW } });
    check(loginRes.redirectTo === '/admin', 'admin login redirects to /admin');
    const admin = loginRes.token as string;
    const sara = await login('sara.mahmoud@uni.edu');
    const mariam = await login('mariam.adel@uni.edu');
    const karim = await login('karim.wael@uni.edu');
    for (let i = 0; i < 5; i++) {
        await call(`lockout attempt ${i + 1}`, 'POST', '/api/auth/login', { body: { email: 'omar.hassan@uni.edu', password: 'bad' }, expect: 401 });
    }
    await call('6th attempt locked → 429', 'POST', '/api/auth/login', { body: { email: 'omar.hassan@uni.edu', password: PW }, expect: 429 });
    await call('me', 'GET', '/api/auth/me', { token: mariam });
    await call('no token → 401', 'GET', '/api/auth/me', { expect: 401 });
    await call('register weak password → 400', 'POST', '/api/auth/register', { body: { fullName: 'Test User', email: 'weak@uni.edu', password: 'short' }, expect: 400 });
    const reg = await call('register', 'POST', '/api/auth/register', {
        body: { role: 'instructor', fullName: 'New Person', email: 'new.person@uni.edu', password: 'Passw0rd1', department: 'CS' },
        expect: 201,
    });
    check(reg.user?.status === 'pending' && reg.redirectTo === '/pending', 'new account is pending → /pending');
    await call('register duplicate email → 409', 'POST', '/api/auth/register', { body: { fullName: 'New Person', email: 'new.person@uni.edu', password: 'Passw0rd1' }, expect: 409 });
    await call('pending account → other endpoints 403', 'GET', '/api/instructor/dashboard', { token: reg.token, expect: 403 });
    await call('forgot password', 'POST', '/api/auth/forgot-password', { body: { email: 'karim.wael@uni.edu' } });
    await call('forgot password, unknown email still 200', 'POST', '/api/auth/forgot-password', { body: { email: 'nobody@x.com' } });
    const token = emails.map((e) => /reset-password\?token=([a-f0-9]+)/.exec(e)?.[1]).filter(Boolean).pop();
    check(token, 'reset link "emailed" (printed) for an existing account');
    await call('reset password', 'POST', '/api/auth/reset-password', { body: { token, password: PW } });
    await call('reset link reused → 400', 'POST', '/api/auth/reset-password', { body: { token, password: PW }, expect: 400 });
    await call('logout', 'POST', '/api/auth/logout', { expect: 204 });

    // ── Student (S1–S8) ───────────────────────────────────────────────────────
    console.log('\n── Student');
    const dash = await call('dashboard', 'GET', '/api/student/dashboard', { token: mariam });
    check(dash.semesterProgress?.totalMaterials === 6 && dash.semesterProgress?.completedMaterials === 2, 'semester progress = 2/6 published materials');
    check(dash.recentGrades?.length === 2, 'dashboard shows 2 recent grades');
    const courses = await call('my courses', 'GET', '/api/student/courses?status=all&sort=progress', { token: mariam });
    check(courses.counts?.all === 3, 'Mariam is enrolled in 3 courses');
    await call('my courses filter + search', 'GET', '/api/student/courses?status=in_progress&q=cs2', { token: mariam });
    await call('invalid filter → 400', 'GET', '/api/student/courses?status=bogus', { token: mariam, expect: 400 });
    const course = await call('course page', 'GET', `/api/courses/${IDS.cs201}`, { token: mariam });
    check(course.instructor?.fullName === 'Dr. Sara Mahmoud' && course.enrollmentId, 'course header has instructor + enrollmentId');
    const mods = await call('course modules', 'GET', `/api/courses/${IDS.cs201}/modules?include=materials,assessments`, { token: mariam });
    check(!mods.modules.flatMap((m: any) => m.materials).some((m: any) => !m.isPublished), 'students never see unpublished materials');
    await call('course not enrolled → 403', 'GET', `/api/courses/${IDS.des105}`, { token: karim, expect: 403 });
    const mat = await call('material', 'GET', `/api/materials/${IDS.lesson1}`, { token: mariam });
    check(mat.fileUrl && mat.next?.id, 'material has fileUrl and next');
    const prog = await call('mark complete + save video position', 'PATCH', `/api/enrollments/${course.enrollmentId}/progress`, {
        token: mariam,
        body: { materialId: IDS.lesson3, completed: true, positionSeconds: 30 },
    });
    check(prog.progressPct === 60, 'progress updates to 3/5 = 60%');
    await call("other student's enrollment → 403", 'PATCH', `/api/enrollments/${course.enrollmentId}/progress`, { token: karim, body: { materialId: IDS.lesson3, completed: true }, expect: 403 });
    await call('assessments list', 'GET', '/api/student/assessments?status=&limit=10', { token: mariam });
    await call('assessments filtered', 'GET', '/api/student/assessments?status=graded&type=assignment', { token: mariam });
    await call('assignment detail', 'GET', `/api/assessments/${IDS.assignment1}`, { token: karim });
    const mine = await call('my submission', 'GET', `/api/assessments/${IDS.assignment1}/submissions/me`, { token: karim });
    check(mine.submission?.status === 'submitted' && mine.attemptsLeft === 1, 'Karim has 1 resubmission left');
    const up = await call('upload file', 'POST', '/api/uploads', { token: karim, form: pdf('karim-v2.pdf'), expect: 201 });
    const bad = new FormData();
    bad.append('file', new Blob(['x'], { type: 'text/plain' }), 'notes.txt');
    await call('upload .txt → 400', 'POST', '/api/uploads', { token: karim, form: bad, expect: 400 });
    await call('submit without "own work" → 400', 'POST', `/api/assessments/${IDS.assignment1}/submissions`, { token: karim, body: { fileIds: [up.fileId] }, expect: 400 });
    await call('submit without files → 400', 'POST', `/api/assessments/${IDS.assignment1}/submissions`, { token: karim, body: { fileIds: [], confirmOwnWork: true }, expect: 400 });
    await call('re-submit', 'POST', `/api/assessments/${IDS.assignment1}/submissions`, { token: karim, body: { fileIds: [up.fileId], comment: 'v2', confirmOwnWork: true }, expect: 201 });
    await call('no attempts left → 409', 'POST', `/api/assessments/${IDS.assignment1}/submissions`, { token: karim, body: { fileIds: [up.fileId], confirmOwnWork: true }, expect: 409 });
    await call('quiz detail', 'GET', `/api/assessments/${IDS.quiz1}`, { token: mariam });
    const att = await call('start quiz attempt', 'POST', `/api/assessments/${IDS.quiz1}/attempts`, { token: mariam, expect: 201 });
    check(!att.questions?.some((q: any) => 'correctOptionIndex' in q), 'quiz questions never include the correct answers');
    check(att.endsAt && att.questions?.length === 4, 'attempt has endsAt and 4 questions');
    const again = await call('refresh resumes the same attempt', 'POST', `/api/assessments/${IDS.quiz1}/attempts`, { token: mariam });
    check(again.attemptId === att.attemptId, 'resumed attempt id matches');
    for (const q of att.questions) {
        const answer = q.type === 'short_answer' ? 'Traversal in both directions.' : 0;
        await call(`answer (${q.type})`, 'PUT', `/api/attempts/${att.attemptId}/answers/${q.id}`, { token: mariam, body: { answer, flagged: q.type === 'short_answer' } });
    }
    await call('answer out of range → 400', 'PUT', `/api/attempts/${att.attemptId}/answers/${att.questions.find((q: any) => q.type === 'mcq').id}`, { token: mariam, body: { answer: 9 }, expect: 400 });
    await call("other student's attempt → 403", 'GET', `/api/attempts/${att.attemptId}`, { token: karim, expect: 403 });
    await call('get attempt', 'GET', `/api/attempts/${att.attemptId}`, { token: mariam });
    const result = await call('submit quiz', 'POST', `/api/attempts/${att.attemptId}/submit`, { token: mariam });
    check(result.status === 'submitted' && result.autoGraded === false, 'short answer → "Submitted, awaiting grading"');
    await call('submit twice → 409', 'POST', `/api/attempts/${att.attemptId}/submit`, { token: mariam, expect: 409 });
    await call('no attempts left → 409', 'POST', `/api/assessments/${IDS.quiz1}/attempts`, { token: mariam, expect: 409 });
    await call('quiz attempts history', 'GET', `/api/assessments/${IDS.quiz1}/submissions/me`, { token: mariam });
    const progress = await call('progress page', 'GET', '/api/student/progress', { token: mariam });
    check(progress.weeklyActivity?.length === 10, 'weekly activity has 10 weeks');
    const grades = await call('course grades', 'GET', `/api/student/courses/${IDS.cs201}/grades`, { token: mariam });
    // (14/17 + 10/15) / 2 = 74.5 % → C
    check(grades.gradePct === 74.5 && grades.letter === 'C', `course grade = 74.5% C (got ${grades.gradePct} ${grades.letter})`);
    await call('student → admin endpoint 403', 'GET', '/api/admin/dashboard', { token: mariam, expect: 403 });
    await call('student → instructor endpoint 403', 'GET', '/api/instructor/dashboard', { token: mariam, expect: 403 });

    // ── Instructor (I1–I7) ────────────────────────────────────────────────────
    console.log('\n── Instructor');
    const idash = await call('dashboard', 'GET', '/api/instructor/dashboard', { token: sara });
    check(idash.stats?.toGradeCount === 2, `2 submissions to grade (got ${idash.stats?.toGradeCount})`);
    await call('my courses', 'GET', '/api/instructor/courses?status=&q=', { token: sara });
    const nc = await call('create course', 'POST', '/api/courses', { token: sara, body: { title: 'Test Course' }, expect: 201 });
    check(nc.status === 'draft', 'new course is a Draft');
    const pub = await call('publish empty course → 422', 'POST', `/api/courses/${nc.id}/publish`, { token: sara, expect: 422 });
    check(pub.details?.missing?.includes('description'), '422 lists the missing items');
    await call('update details', 'PATCH', `/api/courses/${nc.id}`, {
        token: sara,
        body: { code: 'TST101', category: 'Testing', description: 'Made by the API test.', startDate: '2026-09-01', endDate: '2027-01-01' },
    });
    await call('end before start → 400', 'PATCH', `/api/courses/${nc.id}`, { token: sara, body: { startDate: '2027-02-01' }, expect: 400 });
    const m1 = await call('create module', 'POST', `/api/courses/${nc.id}/modules`, { token: sara, body: { title: 'Week 1' }, expect: 201 });
    const m2 = await call('create module 2', 'POST', `/api/courses/${nc.id}/modules`, { token: sara, body: { title: 'Week 2' }, expect: 201 });
    const m3 = await call('create module 3', 'POST', `/api/courses/${nc.id}/modules`, { token: sara, body: { title: 'Temp' }, expect: 201 });
    await call('rename module', 'PATCH', `/api/modules/${m2.id}`, { token: sara, body: { title: 'Week 2 · Lists' } });
    await call('delete module', 'DELETE', `/api/modules/${m3.id}`, { token: sara, expect: 204 });
    await call('reorder modules', 'PATCH', '/api/modules/reorder', { token: sara, body: { courseId: nc.id, moduleIds: [m2.id, m1.id] } });
    const rd = await call('add reading', 'POST', `/api/modules/${m1.id}/materials`, { token: sara, body: { type: 'reading', title: 'Intro', body: '<p>Hi</p>', durationMin: 5, isPublished: true }, expect: 201 });
    const up2 = await call('upload slides', 'POST', '/api/uploads', { token: sara, form: pdf('slides.pdf'), expect: 201 });
    const fm = await call('add file', 'POST', `/api/modules/${m1.id}/materials`, { token: sara, body: { type: 'file', title: 'Slides', fileId: up2.fileId }, expect: 201 });
    const vid = await call('add video', 'POST', `/api/modules/${m2.id}/materials`, { token: sara, body: { type: 'video', title: 'Lecture', url: 'https://example.com/v.mp4', durationMin: 20, isPublished: true }, expect: 201 });
    await call('video without URL → 400', 'POST', `/api/modules/${m2.id}/materials`, { token: sara, body: { type: 'video', title: 'x' }, expect: 400 });
    await call('edit material', 'PATCH', `/api/materials/${fm.id}`, { token: sara, body: { isPublished: true, title: 'Slides v2' } });
    await call('delete material', 'DELETE', `/api/materials/${vid.id}`, { token: sara, expect: 204 });
    await call('reorder materials', 'PATCH', '/api/materials/reorder', { token: sara, body: { moduleId: m1.id, materialIds: [fm.id, rd.id] } });
    await call('builder view (modules)', 'GET', `/api/courses/${nc.id}/modules`, { token: sara });
    await call('publish course', 'POST', `/api/courses/${nc.id}/publish`, { token: sara });
    const quiz = await call('create quiz', 'POST', `/api/courses/${nc.id}/assessments`, {
        token: sara,
        body: { type: 'quiz', title: 'Test Quiz', moduleId: m1.id, dueDate: new Date(Date.now() + 5 * DAY).toISOString(), timeLimitMinutes: 10, maxAttempts: 2 },
        expect: 201,
    });
    check(quiz.isPublished === false, 'new assessment is a draft');
    await call('due before available → 400', 'PUT', `/api/assessments/${quiz.id}`, { token: sara, body: { availableFrom: new Date(Date.now() + 9 * DAY).toISOString() }, expect: 400 });
    await call('time limit 400 → 400', 'PUT', `/api/assessments/${quiz.id}`, { token: sara, body: { timeLimitMinutes: 400 }, expect: 400 });
    await call('publish quiz with no questions → 422', 'POST', `/api/assessments/${quiz.id}/publish`, { token: sara, expect: 422 });
    await call('MCQ with 1 option → 400', 'POST', `/api/assessments/${quiz.id}/questions`, { token: sara, body: { type: 'mcq', questionText: 'Q?', options: ['A'], correctOptionIndex: 0 }, expect: 400 });
    const q1 = await call('add MCQ', 'POST', `/api/assessments/${quiz.id}/questions`, { token: sara, body: { type: 'mcq', questionText: '2+2?', options: ['3', '4'], correctOptionIndex: 1, points: 2 }, expect: 201 });
    const q2 = await call('add true/false', 'POST', `/api/assessments/${quiz.id}/questions`, { token: sara, body: { type: 'true_false', questionText: 'Sky is blue', correctOptionIndex: 0, points: 1 }, expect: 201 });
    const q3 = await call('add short answer', 'POST', `/api/assessments/${quiz.id}/questions`, { token: sara, body: { type: 'short_answer', questionText: 'Explain', points: 3 }, expect: 201 });
    await call('delete question', 'DELETE', `/api/questions/${q3.id}`, { token: sara, expect: 204 });
    await call('reorder questions', 'PATCH', `/api/assessments/${quiz.id}/questions/reorder`, { token: sara, body: { questionIds: [q2.id, q1.id] } });
    await call('edit question', 'PATCH', `/api/questions/${q1.id}`, { token: sara, body: { questionText: 'What is 2+2?' } });
    await call('update quiz', 'PUT', `/api/assessments/${quiz.id}`, { token: sara, body: { description: 'Warm-up', weight: 2 } });
    const pq = await call('publish quiz', 'POST', `/api/assessments/${quiz.id}/publish`, { token: sara });
    check(pq.maxScore === 3, 'quiz max score = sum of question points (3)');
    const asg = await call('create assignment with rubric', 'POST', `/api/courses/${nc.id}/assessments`, {
        token: sara,
        body: { type: 'assignment', title: 'Essay', dueDate: new Date(Date.now() + 3 * DAY).toISOString(), allowedFileTypes: ['PDF'], rubric: [{ criterion: 'Content', points: 6 }, { criterion: 'Style', points: 4 }] },
        expect: 201,
    });
    check(asg.maxScore === 10, 'assignment max score = rubric total (10)');
    await call('delete assignment', 'DELETE', `/api/assessments/${asg.id}`, { token: sara, expect: 204 });
    await call('delete quiz with a submission → 409', 'DELETE', `/api/assessments/${IDS.quiz1}`, { token: sara, expect: 409 });
    const queue = await call('grading queue', 'GET', '/api/instructor/submissions?status=needs_grading', { token: sara });
    check(queue.items?.length === 2, 'queue shows Karim\'s assignment + Mariam\'s quiz');
    await call('grading queue — all', 'GET', '/api/instructor/submissions?status=all&q=karim', { token: sara });
    const det = await call('submission detail', 'GET', `/api/submissions/${IDS.subKarim}`, { token: sara });
    check(det.files?.length === 1 && det.assessment?.rubric?.length === 3, 'detail has files and rubric');
    await call('grade without rubric scores → 400', 'PUT', `/api/submissions/${IDS.subKarim}/grade`, { token: sara, body: { feedback: 'x' }, expect: 400 });
    await call('rubric points over max → 400', 'PUT', `/api/submissions/${IDS.subKarim}/grade`, {
        token: sara,
        body: { rubricScores: [{ criterionId: 'c1', points: 99 }, { criterionId: 'c2', points: 4 }, { criterionId: 'c3', points: 3 }] },
        expect: 400,
    });
    const g = await call('grade with rubric', 'PUT', `/api/submissions/${IDS.subKarim}/grade`, {
        token: sara,
        body: { rubricScores: [{ criterionId: 'c1', points: 7 }, { criterionId: 'c2', points: 4 }, { criterionId: 'c3', points: 3 }], feedback: 'Nice', release: false },
    });
    check(g.score === 14 && g.isReleased === false, 'score = rubric sum (14), not released yet');
    const hidden = await call('student cannot see an unreleased grade', 'GET', `/api/assessments/${IDS.assignment1}/submissions/me`, { token: karim });
    check(hidden.submission?.score === undefined || hidden.submission?.score === null, 'unreleased score is hidden from the student');
    await call('release grades (bulk)', 'POST', '/api/instructor/submissions/release', { token: sara, body: { submissionIds: [IDS.subKarim] } });
    const shown = await call('student sees the released grade', 'GET', `/api/assessments/${IDS.assignment1}/submissions/me`, { token: karim });
    check(shown.submission?.score === 14, 'released score visible to the student');
    const quizSub = queue.items.find((i: any) => i.type === 'quiz');
    const qd = await call('quiz submission detail', 'GET', `/api/submissions/${quizSub.id}`, { token: sara });
    const sa = qd.questions.find((q: any) => q.needsGrading);
    const qg = await call('grade short answer', 'PUT', `/api/submissions/${quizSub.id}/grade`, { token: sara, body: { questionScores: { [sa.id]: 2 }, release: true } });
    // Seed quiz: Q1 MCQ 5 pts (answered 0 = correct), Q2 MCQ 5 pts (0 = wrong), Q3 T/F 2 pts (0 = correct), Q4 short answer 3 pts (manual 2)
    check(qg.score === 5 + 0 + 2 + 2, `quiz total = auto 7 + manual 2 = 9 (got ${qg.score})`);
    const zip = await call('download all files (.zip)', 'GET', `/api/instructor/submissions/download?ids=${IDS.subKarim}`, { token: sara, raw: true });
    check(zip.byteLength > 100, 'zip has content');
    const cp = await call('course progress', 'GET', `/api/instructor/courses/${IDS.cs201}/progress?segment=all&sort=progress`, { token: sara });
    check(cp.students?.length === 2 && cp.gradeDistribution?.length === 7, 'progress lists 2 students and A–F distribution');
    const csv = await call('export CSV', 'GET', `/api/instructor/courses/${IDS.cs201}/progress?format=csv`, { token: sara });
    check(typeof csv === 'string' && csv.startsWith('name,email'), 'CSV has a header row');
    await call('student detail drawer', 'GET', `/api/instructor/courses/${IDS.cs201}/students/${IDS.mariam}`, { token: sara });
    await call('unpublish', 'POST', `/api/courses/${nc.id}/unpublish`, { token: sara, body: {} });
    await call('duplicate course', 'POST', `/api/courses/${nc.id}/duplicate`, { token: sara, expect: 201 });
    await call("someone else's course → 403", 'PATCH', `/api/courses/${nc.id}`, { token: karim, body: { title: 'x' }, expect: 403 });

    // ── Admin (AD1–AD6) ───────────────────────────────────────────────────────
    console.log('\n── Admin');
    const ad = await call('dashboard', 'GET', '/api/admin/dashboard', { token: admin });
    check(ad.pendingUsers?.length >= 2, 'dashboard lists pending users');
    const pending = await call('users — pending tab', 'GET', '/api/admin/users?status=pending&limit=10', { token: admin });
    check(pending.items.every((x: any) => x.status === 'pending'), 'pending filter works');
    await call('users — search', 'GET', '/api/admin/users?q=mariam&role=student&joined=365d', { token: admin });
    await call('user profile drawer', 'GET', `/api/admin/users/${IDS.mariam}`, { token: admin });
    const appr = await call('approve', 'PATCH', `/api/admin/users/${reg.user.id}`, { token: admin, body: { status: 'active' } });
    check(appr.message === 'Account approved — user notified by email', 'approve toast text matches the design');
    await call('reject', 'PATCH', `/api/admin/users/${IDS.pendingInstructor}`, { token: admin, body: { status: 'rejected', rejectionReason: 'Unknown department' } });
    await call('reject an active user → 409', 'PATCH', `/api/admin/users/${IDS.mariam}`, { token: admin, body: { status: 'rejected' }, expect: 409 });
    await call('deactivate yourself → 409', 'PATCH', `/api/admin/users/${IDS.admin}`, { token: admin, body: { status: 'deactivated' }, expect: 409 });
    const nu = await call('add user', 'POST', '/api/admin/users', { token: admin, body: { fullName: 'Created Student', email: 'created@uni.edu', role: 'student' }, expect: 201 });
    check(nu.status === 'active', 'admin-created user is active immediately');
    await call('send password reset', 'POST', `/api/admin/users/${nu.id}/reset-password`, { token: admin });
    await call('bulk approve', 'POST', '/api/admin/users/bulk', { token: admin, body: { action: 'approve', userIds: [IDS.pendingStudent] } });
    await call('edit user', 'PATCH', `/api/admin/users/${nu.id}`, { token: admin, body: { fullName: 'Created Student Two' } });
    await call('deactivate karim', 'PATCH', `/api/admin/users/${IDS.karim}`, { token: admin, body: { status: 'deactivated' } });
    await call('deactivated user is blocked → 403', 'GET', '/api/student/dashboard', { token: karim, expect: 403 });
    await call('reactivate karim', 'PATCH', `/api/admin/users/${IDS.karim}`, { token: admin, body: { status: 'active' } });
    await call('courses', 'GET', '/api/admin/courses?status=published&q=', { token: admin });
    await call('course drawer', 'GET', `/api/admin/courses/${IDS.cs201}`, { token: admin });
    const ac = await call('add course', 'POST', '/api/admin/courses', {
        token: admin,
        body: { title: 'Networks', code: 'NET101', category: 'Computer Science', description: 'Intro', startDate: '2026-09-01', endDate: '2027-01-15', capacity: 2, instructorId: IDS.sara, status: 'draft' },
        expect: 201,
    });
    await call('duplicate code → 409', 'POST', '/api/admin/courses', { token: admin, body: { title: 'Dup', code: 'NET101', category: 'C', description: 'd' }, expect: 409 });
    await call('invalid code → 400', 'POST', '/api/admin/courses', { token: admin, body: { title: 'X', code: 'bad code!', category: 'C', description: 'd' }, expect: 400 });
    await call('edit course', 'PUT', `/api/admin/courses/${ac.id}`, { token: admin, body: { capacity: 2, status: 'published' } });
    await call('enrolled list', 'GET', `/api/admin/courses/${ac.id}/enrollments`, { token: admin });
    await call('available students', 'GET', `/api/admin/users?role=student&status=active&notEnrolledIn=${ac.id}`, { token: admin });
    const en = await call('enroll 2 students', 'POST', `/api/admin/courses/${ac.id}/enrollments`, { token: admin, body: { studentIds: [IDS.mariam, IDS.karim] }, expect: 201 });
    check(en.course?.seatsLeft === 0, 'no seats left');
    const full = await call('over capacity → 409', 'POST', `/api/admin/courses/${ac.id}/enrollments`, { token: admin, body: { studentIds: [nu.id] }, expect: 409 });
    check(full.code === 'COURSE_FULL', 'COURSE_FULL error');
    await call('enroll a pending account → 400', 'POST', `/api/admin/courses/${ac.id}/enrollments`, { token: admin, body: { studentIds: [IDS.pendingInstructor] }, expect: 400 });
    const imp = await call('CSV import preview', 'POST', `/api/admin/courses/${ac.id}/enrollments/import`, {
        token: admin,
        body: { csv: 'email\nmariam.adel@uni.edu\nnobody@uni.edu\ncreated@uni.edu' },
    });
    check(imp.summary?.alreadyEnrolled === 1 && imp.summary?.notFound === 1 && imp.summary?.matched === 1, 'CSV preview: 1 matched, 1 not found, 1 already enrolled');
    await call('remove from course', 'DELETE', `/api/admin/courses/${ac.id}/enrollments/${IDS.karim}`, { token: admin });
    await call('delete course with students → 409', 'DELETE', `/api/admin/courses/${ac.id}`, { token: admin, expect: 409 });
    await call('archive while assessment open → 409', 'POST', `/api/admin/courses/${IDS.cs201}/archive`, { token: admin, expect: 409 });
    await call('archive', 'POST', `/api/admin/courses/${ac.id}/archive`, { token: admin });
    await call('enroll into archived → 400', 'POST', `/api/admin/courses/${ac.id}/enrollments`, { token: admin, body: { studentIds: [nu.id] }, expect: 400 });
    await call('restore', 'POST', `/api/admin/courses/${ac.id}/restore`, { token: admin, body: {} });
    const dup = await call('duplicate', 'POST', `/api/admin/courses/${ac.id}/duplicate`, { token: admin, expect: 201 });
    await call('delete empty course', 'DELETE', `/api/admin/courses/${dup.id}`, { token: admin });
    await call('delete user, wrong email typed → 400', 'DELETE', `/api/admin/users/${nu.id}`, { token: admin, body: { confirmEmail: 'x@y.z' }, expect: 400 });
    await call('delete user', 'DELETE', `/api/admin/users/${nu.id}`, { token: admin, body: { confirmEmail: 'created@uni.edu' } });
    await call('delete Karim (has submissions)', 'DELETE', `/api/admin/users/${IDS.karim}`, { token: admin, body: { confirmEmail: 'karim.wael@uni.edu' } });
    const anon = await call('his submission is kept as "Deleted user"', 'GET', `/api/submissions/${IDS.subKarim}`, { token: sara });
    check(anon.student?.fullName === 'Deleted user', 'submission anonymized, not deleted');

    // ── Notifications ─────────────────────────────────────────────────────────
    console.log('\n── Notifications');
    const notes = await call('list', 'GET', '/api/notifications', { token: mariam });
    check(notes.items?.some((n: any) => n.type === 'grade_released'), 'Mariam got a "grade released" notification');
    await call('mark read', 'PATCH', `/api/notifications/${notes.items[0].id}/read`, { token: mariam, expect: 204 });
    await call('mark all read', 'POST', '/api/notifications/read-all', { token: mariam, expect: 204 });
    await call('unknown route → 404', 'GET', '/api/nope', { token: mariam, expect: 404 });
}

// ── Route coverage: every registered route must have been called ────────────
function registeredRoutes(router: any, prefix = '/api'): { method: string; path: string }[] {
    const out: { method: string; path: string }[] = [];
    for (const layer of router.stack) {
        if (layer.route) {
            const full = (prefix + layer.route.path).replace(/\/+$/, '') || '/';
            for (const m of Object.keys(layer.route.methods)) out.push({ method: m.toUpperCase(), path: full });
        } else if (layer.name === 'router' && layer.handle?.stack) {
            const mount = layer.regexp.source.replace('^\\', '').replace('\\/?(?=\\/|$)', '').replace(/\\\//g, '/');
            out.push(...registeredRoutes(layer.handle, prefix + mount));
        }
    }
    return out;
}

function toRegex(p: string) {
    return new RegExp('^' + p.replace(/:[^/]+/g, '[^/]+') + '/?$');
}

async function main() {
    console.log(`Preparing test database ${u.pathname.slice(1)} …`);
    sh('npx tsx src/utils/dbInit.ts'); // creates the DB if needed
    sh('npx tsx src/utils/dbReset.ts');
    sh('npx tsx src/utils/dbInit.ts');
    sh('npx tsx src/utils/seed.ts');

    // Capture "emails" (the dev email service prints to the console)
    const origLog = console.log;
    console.log = (...args: unknown[]) => {
        const s = args.map(String).join(' ');
        if (s.includes('[email]')) {
            emails.push(s);
            return;
        }
        if (/^\[(GET|POST|PUT|PATCH|DELETE)\]/.test(s)) return; // request logger noise
        origLog(...args);
    };

    const { default: app } = await import('../src/app');
    const { default: apiRoutes } = await import('../src/routes');
    const { pool } = await import('../src/config/db');
    const server = app.listen(0);
    BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
        await run();
    } catch (err) {
        fail++;
        failures.push(`Test crashed: ${(err as Error).stack}`);
        console.log('✘ test crashed', err);
    }

    const routes = registeredRoutes(apiRoutes).filter((r) => r.path !== '/api');
    const uncovered = routes.filter((r) => !hits.some((h) => h.method === r.method && toRegex(r.path).test(h.path)));
    console.log(`\n── Route coverage: ${routes.length - uncovered.length}/${routes.length} registered endpoints called`);
    for (const r of uncovered) console.log(`  ✘ never called: ${r.method} ${r.path}`);

    console.log(`\n${pass} checks passed, ${fail} failed${uncovered.length ? `, ${uncovered.length} endpoints untested` : ''}`);
    if (failures.length) console.log('\nFailures:\n- ' + failures.join('\n- '));

    server.close();
    await pool.end();
    process.exit(fail > 0 || uncovered.length > 0 ? 1 : 0);
}

main();
