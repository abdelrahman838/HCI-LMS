//Inserts sample Admin, Instructor, Student & courses
import bcrypt from 'bcryptjs';
import { getClient, pool } from '../config/db';
import { writeSampleFiles } from './sampleFiles';

const IDS = {
    // Users
    admin: '10000000-0000-0000-0000-000000000001',
    sara: '10000000-0000-0000-0000-000000000002',
    mariam: '10000000-0000-0000-0000-000000000003',
    karim: '10000000-0000-0000-0000-000000000004',
    pendingStudent: '10000000-0000-0000-0000-000000000005',
    pendingInstructor: '10000000-0000-0000-0000-000000000006',

    // Courses
    cs201: '20000000-0000-0000-0000-000000000001',
    des105: '20000000-0000-0000-0000-000000000002',
    cs240: '20000000-0000-0000-0000-000000000003',

    // Lessons (CS201)
    lesson1: '30000000-0000-0000-0000-000000000001',
    lesson2: '30000000-0000-0000-0000-000000000002',
    lesson3: '30000000-0000-0000-0000-000000000003',

    // Assignments & Submissions
    assignment1: '40000000-0000-0000-0000-000000000001',
    subMariam: '41000000-0000-0000-0000-000000000001',
    subKarim: '41000000-0000-0000-0000-000000000002',

    // Quizzes
    quiz1: '50000000-0000-0000-0000-000000000001',
    q1: '51000000-0000-0000-0000-000000000001',
    q2: '51000000-0000-0000-0000-000000000002',
    attemptMariam: '52000000-0000-0000-0000-000000000001',
    q3: '51000000-0000-0000-0000-000000000003',
    q4: '51000000-0000-0000-0000-000000000004',

    // Modules & extra materials
    mod1: '60000000-0000-0000-0000-000000000001',
    mod2: '60000000-0000-0000-0000-000000000002',
    modDes1: '60000000-0000-0000-0000-000000000003',
    lessonVideo: '30000000-0000-0000-0000-000000000004',
    lessonReading: '30000000-0000-0000-0000-000000000005',
    lessonLink: '30000000-0000-0000-0000-000000000006',
    lessonDes1: '30000000-0000-0000-0000-000000000007',

    // Draft course
    cs310: '20000000-0000-0000-0000-000000000004',
};

async function seed() {
    const client = await getClient();

    try {
        await client.query('BEGIN');

        const passwordHash = await bcrypt.hash('Edura123', 10);

        // 1. Users
        await client.query(
            `INSERT INTO users (id, full_name, email, password_hash, role, status)
       VALUES
         ($1, 'System Admin', 'admin@uni.edu', $7, 'admin', 'active'),
         ($2, 'Dr. Sara Mahmoud', 'sara.mahmoud@uni.edu', $7, 'instructor', 'active'),
         ($3, 'Mariam Adel', 'mariam.adel@uni.edu', $7, 'student', 'active'),
         ($4, 'Karim Wael', 'karim.wael@uni.edu', $7, 'student', 'active'),
         ($5, 'Omar Hassan', 'omar.hassan@uni.edu', $7, 'student', 'pending'),
         ($6, 'Dr. Tarek Nabil', 'tarek.nabil@uni.edu', $7, 'instructor', 'pending')
       ON CONFLICT (id) DO NOTHING`,
            [
                IDS.admin,
                IDS.sara,
                IDS.mariam,
                IDS.karim,
                IDS.pendingStudent,
                IDS.pendingInstructor,
                passwordHash,
            ]
        );

        // 2. Courses
        await client.query(
            `INSERT INTO courses (id, code, title, description, category, instructor_id, capacity, start_date, end_date, status, cover_theme)
       VALUES
         ($1, 'CS201', 'Data Structures & Algorithms', 'Core linear and non-linear data structures and algorithm analysis.', 'Computer Science', $4, 40, '2026-09-15', '2027-01-15', 'active', 'blue-orange'),
         ($2, 'DES105', 'UI/UX Design Fundamentals', 'User research, wireframing, and interaction design principles.', 'Design', $4, 30, '2026-09-15', '2027-01-15', 'active', 'purple-blue'),
         ($3, 'CS240', 'Database Systems', 'Relational modeling, SQL, indexing, and transactions.', 'Computer Science', $4, 35, '2026-09-15', '2027-01-15', 'active', 'dark-blue')
       ON CONFLICT (id) DO NOTHING`,
            [IDS.cs201, IDS.des105, IDS.cs240, IDS.sara]
        );

        // 3. Enrollments
        await client.query(
            `INSERT INTO enrollments (student_id, course_id, enrolled_by)
       VALUES
         ($1, $3, $6),
         ($1, $4, $6),
         ($1, $5, $6),
         ($2, $3, $6),
         ($2, $5, $6)
       ON CONFLICT (student_id, course_id) DO NOTHING`,
            [IDS.mariam, IDS.karim, IDS.cs201, IDS.des105, IDS.cs240, IDS.admin]
        );

        // 4. Lessons (CS201)
        await client.query(
            `INSERT INTO lessons (id, course_id, title, content, material_url, file_type, file_size_bytes, duration_minutes, order_index)
       VALUES
         ($1, $4, 'Arrays & Complexity', 'Big-O notation and contiguous memory layouts.', '/uploads/cs201-arrays.pdf', 'PDF', 1048576, 45, 1),
         ($2, $4, 'Linked lists', 'Singly and doubly linked list operations and pointer manipulation.', '/uploads/cs201-linked-lists.pdf', 'PDF', 2097152, 60, 2),
         ($3, $4, 'Stacks & Queues', 'LIFO and FIFO abstract data types and applications.', '/uploads/cs201-stacks-queues.pdf', 'PDF', 1572864, 50, 3)
       ON CONFLICT (id) DO NOTHING`,
            [IDS.lesson1, IDS.lesson2, IDS.lesson3, IDS.cs201]
        );

        // 5. Lesson Progress (Mariam completed 2 of 3 lessons -> 67%)
        await client.query(
            `INSERT INTO lesson_progress (student_id, lesson_id)
       VALUES
         ($1, $2),
         ($1, $3)
       ON CONFLICT (student_id, lesson_id) DO NOTHING`,
            [IDS.mariam, IDS.lesson1, IDS.lesson2]
        );

        // 6. Assignment & Submissions (1 graded for Mariam, 1 pending in queue for Karim)
        await client.query(
            `INSERT INTO assignments (id, course_id, title, description, due_date, max_score)
       VALUES
         ($1, $2, 'Assignment 2: Linked lists', 'Implement a doubly linked list with reverse and merge methods.', NOW() + INTERVAL '2 days', 17)
       ON CONFLICT (id) DO NOTHING`,
            [IDS.assignment1, IDS.cs201]
        );

        await client.query(
            `INSERT INTO assignment_submissions (id, assignment_id, student_id, file_url, file_name, file_type, file_size_bytes, status, score, feedback, graded_by, graded_at)
       VALUES
         ($1, $3, $4, '/uploads/mariam-linked-lists.pdf', 'mariam-linked-lists.pdf', 'PDF', 524288, 'graded', 14, 'Clean implementation; watch edge case on empty list deletion.', $6, NOW()),
         ($2, $3, $5, '/uploads/karim-linked-lists.zip', 'karim-linked-lists.zip', 'ZIP', 1024000, 'submitted', NULL, NULL, NULL, NULL)
       ON CONFLICT (id) DO NOTHING`,
            [IDS.subMariam, IDS.subKarim, IDS.assignment1, IDS.mariam, IDS.karim, IDS.sara]
        );

        // 7. Quiz, Questions & Attempt
        await client.query(
            `INSERT INTO quizzes (id, course_id, title, due_date, time_limit_minutes, max_score)
       VALUES
         ($1, $2, 'Quiz 1: Linear Structures', NOW() + INTERVAL '5 days', 20, 10)
       ON CONFLICT (id) DO NOTHING`,
            [IDS.quiz1, IDS.cs201]
        );

        await client.query(
            `INSERT INTO quiz_questions (id, quiz_id, question_text, options, correct_option_index, points, order_index)
       VALUES
         ($1, $3, 'What is the time complexity of inserting at the head of a singly linked list?', '["O(1)", "O(log n)", "O(n)", "O(n^2)"]'::jsonb, 0, 5, 1),
         ($2, $3, 'Which data structure follows LIFO order?', '["Queue", "Stack", "Linked List", "Hash Map"]'::jsonb, 1, 5, 2)
       ON CONFLICT (id) DO NOTHING`,
            [IDS.q1, IDS.q2, IDS.quiz1]
        );

        await client.query(
            `INSERT INTO quiz_attempts (id, quiz_id, student_id, answers, score)
       VALUES
         ($1, $2, $3, $4::jsonb, 10)
       ON CONFLICT (id) DO NOTHING`,
            [
                IDS.attemptMariam,
                IDS.quiz1,
                IDS.mariam,
                JSON.stringify({ [IDS.q1]: 0, [IDS.q2]: 1 }),
            ]
        );

        // 8. Modules + extra material types (video / reading / link) for the course builder & player
        await client.query(
            `INSERT INTO modules (id, course_id, title, order_index)
       VALUES
         ($1, $4, 'Module 1 · Foundations', 1),
         ($2, $4, 'Module 2 · Linear structures', 2),
         ($3, $5, 'Module 1 · Research & wireframes', 1)
       ON CONFLICT (id) DO NOTHING`,
            [IDS.mod1, IDS.mod2, IDS.modDes1, IDS.cs201, IDS.des105]
        );

        await client.query(
            `UPDATE lessons SET module_id = $1, type = 'file' WHERE id = $2;`,
            [IDS.mod1, IDS.lesson1]
        );
        await client.query(
            `UPDATE lessons SET module_id = $1, type = 'file' WHERE id = ANY($2::uuid[])`,
            [IDS.mod2, [IDS.lesson2, IDS.lesson3]]
        );
        // Remove the auto-created "Module 1" placeholder if the migration made one before seeding
        await client.query(
            `DELETE FROM modules m
       WHERE m.course_id = $1 AND m.id <> ALL($2::uuid[])
         AND NOT EXISTS (SELECT 1 FROM lessons l WHERE l.module_id = m.id)`,
            [IDS.cs201, [IDS.mod1, IDS.mod2]]
        );

        await client.query(
            `INSERT INTO lessons (id, course_id, module_id, type, title, content, material_url, duration_minutes, order_index, is_published)
       VALUES
         ($1, $5, $6, 'video', 'Welcome & course overview', NULL, 'https://www.youtube.com/watch?v=8hly31xKli0', 12, 0, TRUE),
         ($2, $5, $7, 'reading', 'Reading: When to use which structure', '<p>Arrays give O(1) random access; linked lists give O(1) insertion at the head…</p>', NULL, 15, 4, TRUE),
         ($3, $5, $7, 'link', 'Visualgo — linked list visualiser', NULL, 'https://visualgo.net/en/list', 10, 5, FALSE),
         ($4, $8, $9, 'video', 'What is UX?', NULL, 'https://www.youtube.com/watch?v=SRec90j6lTY', 18, 1, TRUE)
       ON CONFLICT (id) DO NOTHING`,
            [IDS.lessonVideo, IDS.lessonReading, IDS.lessonLink, IDS.lessonDes1, IDS.cs201, IDS.mod1, IDS.mod2, IDS.des105, IDS.modDes1]
        );

        // Attach assessments to modules; give the assignment a rubric
        await client.query(
            `UPDATE assignments
       SET module_id = $2, available_from = NOW() - INTERVAL '7 days', max_attempts = 2,
           rubric = $3::jsonb, weight = 1
       WHERE id = $1`,
            [
                IDS.assignment1,
                IDS.mod2,
                JSON.stringify([
                    { id: 'c1', criterion: 'Correctness', points: 8 },
                    { id: 'c2', criterion: 'Code quality', points: 5 },
                    { id: 'c3', criterion: 'Tests', points: 4 },
                ]),
            ]
        );
        await client.query(
            `UPDATE assignment_submissions SET rubric_scores = $2::jsonb, is_released = TRUE WHERE id = $1`,
            [
                IDS.subMariam,
                JSON.stringify([
                    { criterionId: 'c1', points: 7 },
                    { criterionId: 'c2', points: 4 },
                    { criterionId: 'c3', points: 3 },
                ]),
            ]
        );
        await client.query(
            `UPDATE quizzes SET module_id = $2, available_from = NOW() - INTERVAL '1 day', max_attempts = 2,
              description = 'Covers arrays, linked lists, stacks and queues.'
       WHERE id = $1`,
            [IDS.quiz1, IDS.mod2]
        );
        await client.query(
            `UPDATE quiz_attempts SET status = 'graded', attempt_number = 1,
              started_at = NOW() - INTERVAL '2 days 15 minutes', submitted_at = NOW() - INTERVAL '2 days',
              graded_at = NOW() - INTERVAL '2 days', is_released = TRUE
       WHERE id = $1`,
            [IDS.attemptMariam]
        );
        await client.query(
            `INSERT INTO quiz_questions (id, quiz_id, type, question_text, options, correct_option_index, points, order_index)
       VALUES
         ($1, $3, 'true_false', 'A queue removes elements in FIFO order.', '["True", "False"]'::jsonb, 0, 2, 3),
         ($2, $3, 'short_answer', 'Explain one advantage of a doubly linked list over a singly linked list.', '[]'::jsonb, NULL, 3, 4)
       ON CONFLICT (id) DO NOTHING`,
            [IDS.q3, IDS.q4, IDS.quiz1]
        );
        await client.query(
            `UPDATE quizzes SET max_score = (SELECT SUM(points) FROM quiz_questions WHERE quiz_id = $1) WHERE id = $1`,
            [IDS.quiz1]
        );

        // Draft course owned by the instructor (course builder demo)
        await client.query(
            `INSERT INTO courses (id, code, title, description, category, instructor_id, capacity, status, created_by)
       VALUES ($1, 'CS310', 'Operating Systems', NULL, 'Computer Science', $2, 30, 'draft', $2)
       ON CONFLICT (id) DO NOTHING`,
            [IDS.cs310, IDS.sara]
        );

        // Material activity, learning activity & notifications
        await client.query(
            `INSERT INTO material_activity (student_id, lesson_id, position_seconds, opened_at)
       VALUES ($1, $2, 0, NOW() - INTERVAL '1 day'), ($1, $3, 0, NOW() - INTERVAL '3 hours')
       ON CONFLICT (student_id, lesson_id) DO NOTHING`,
            [IDS.mariam, IDS.lesson1, IDS.lesson2]
        );
        await client.query(
            `INSERT INTO activity_events (user_id, course_id, type, minutes, created_at)
       SELECT $1, $2, 'material_completed', 30 + (g * 7) % 50, NOW() - (g || ' days')::INTERVAL
       FROM generate_series(0, 60, 3) g
       WHERE NOT EXISTS (SELECT 1 FROM activity_events WHERE user_id = $1)`,
            [IDS.mariam, IDS.cs201]
        );
        await client.query(
            `INSERT INTO activity_events (user_id, course_id, type, minutes, created_at)
       SELECT $1, $2, 'material_opened', 20, NOW() - INTERVAL '12 days'
       WHERE NOT EXISTS (SELECT 1 FROM activity_events WHERE user_id = $1)`,
            [IDS.karim, IDS.cs201]
        );
        await client.query(
            `INSERT INTO notifications (user_id, type, title, body, link)
       SELECT $1, 'grade_released', 'Assignment 2 graded', 'You scored 14/17 on Assignment 2: Linked lists.', '/student/assessments/' || $2
       WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE user_id = $1)`,
            [IDS.mariam, IDS.assignment1]
        );
        await client.query(
            `INSERT INTO audit_log (actor_id, actor_name, action, target_type, target_id, target_label)
       SELECT $1, 'System Admin', 'enrollment.created', 'course', $2, 'CS201'
       WHERE NOT EXISTS (SELECT 1 FROM audit_log)`,
            [IDS.admin, IDS.cs201]
        );

        // 9. Real files behind the seeded links (also repairs databases seeded before these existed)
        await client.query(
            `UPDATE lessons SET material_url = '/uploads/cs201-stacks-queues.pdf', file_type = 'PDF'
       WHERE id = $1 AND material_url = '/uploads/cs201-stacks-queues.pptx'`,
            [IDS.lesson3]
        );
        for (const [url, size] of Object.entries(await writeSampleFiles())) {
            await client.query(`UPDATE lessons SET file_size_bytes = $1 WHERE material_url = $2`, [size, url]);
        }

        await client.query('COMMIT');
        console.log('Seed data inserted successfully.');
        console.log('All seeded accounts use the password: Edura123');
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Seeding failed:', err);
        process.exitCode = 1;
    } finally {
        client.release();
        await pool.end();
    }
}

seed();