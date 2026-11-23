//Inserts sample Admin, Instructor, Student & courses
import bcrypt from 'bcryptjs';
import { getClient, pool } from '../config/db';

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
         ($3, $4, 'Stacks & Queues', 'LIFO and FIFO abstract data types and applications.', '/uploads/cs201-stacks-queues.pptx', 'PPTX', 1572864, 50, 3)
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

        await client.query('COMMIT');
        console.log('Seed data inserted successfully.');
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