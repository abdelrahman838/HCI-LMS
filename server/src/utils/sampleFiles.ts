// Small real files behind the seeded /uploads/... links, so materials and submissions can be opened.
import fs from 'fs';
import path from 'path';
import archiver from 'archiver';
import { config } from '../config/env';

/** Builds a valid one-page PDF. */
function pdf(title: string, lines: string[]): Buffer {
    const esc = (s: string) => s.replace(/[\\()]/g, '\\$&');
    const text = [
        'BT /F1 22 Tf 60 770 Td',
        `(${esc(title)}) Tj`,
        '/F1 12 Tf 0 -36 Td 18 TL',
        ...lines.map((l) => `(${esc(l)}) Tj T*`),
        'ET',
    ].join('\n');
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        `<< /Length ${Buffer.byteLength(text, 'latin1')} >>\nstream\n${text}\nendstream`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    let out = '%PDF-1.4\n';
    const offsets = objects.map((body, i) => {
        const offset = out.length;
        out += `${i + 1} 0 obj\n${body}\nendobj\n`;
        return offset;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
    out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
}

function zip(file: string, entries: Record<string, string>): Promise<void> {
    return new Promise((resolve, reject) => {
        const output = fs.createWriteStream(file);
        const archive = archiver('zip');
        output.on('close', () => resolve());
        output.on('error', reject);
        archive.on('error', reject);
        archive.pipe(output);
        for (const [name, content] of Object.entries(entries)) archive.append(content, { name });
        void archive.finalize();
    });
}

const PDFS: Record<string, [string, string[]]> = {
    'cs201-arrays.pdf': [
        'CS201: Arrays & Complexity',
        ['An array stores its items in one contiguous block of memory.', '', 'Access by index: O(1)', 'Search (unsorted): O(n)', 'Insert or delete in the middle: O(n)'],
    ],
    'cs201-linked-lists.pdf': [
        'CS201: Linked Lists',
        ['A linked list is a chain of nodes joined by pointers.', '', 'Insert at the head: O(1)', 'Access by position: O(n)', 'Doubly linked lists also point to the previous node.'],
    ],
    'cs201-stacks-queues.pdf': [
        'CS201: Stacks & Queues',
        ['Stack: last in, first out (LIFO). Used for undo and function calls.', 'Queue: first in, first out (FIFO). Used for scheduling.', '', 'Push, pop, enqueue and dequeue are all O(1).'],
    ],
    'mariam-linked-lists.pdf': ['Assignment 2: Linked lists', ['Mariam Adel', '', 'Doubly linked list with reverse and merge methods.']],
};

/** Writes the sample files that don't exist yet. Returns the PDF sizes by URL. */
export async function writeSampleFiles(): Promise<Record<string, number>> {
    fs.mkdirSync(config.uploadDir, { recursive: true });
    const sizes: Record<string, number> = {};
    for (const [name, [title, lines]] of Object.entries(PDFS)) {
        const file = path.join(config.uploadDir, name);
        if (!fs.existsSync(file)) fs.writeFileSync(file, pdf(title, lines));
        sizes[`/uploads/${name}`] = fs.statSync(file).size;
    }
    const zipFile = path.join(config.uploadDir, 'karim-linked-lists.zip');
    if (!fs.existsSync(zipFile)) {
        await zip(zipFile, { 'README.txt': 'Assignment 2: Linked lists\nKarim Wael\n', 'LinkedList.java': 'class LinkedList { Node head; }\n' });
    }
    return sizes;
}
