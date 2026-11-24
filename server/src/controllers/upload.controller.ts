// POST /api/uploads (multipart) → fileId
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Request, Response } from 'express';
import multer from 'multer';
import { query } from '../config/db';
import { config } from '../config/env';
import { badRequest } from '../utils/http';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
const ALLOWED_EXT = ['PDF', 'DOCX', 'PPTX', 'ZIP', 'PNG', 'JPG', 'JPEG'];

fs.mkdirSync(config.uploadDir, { recursive: true });

export const uploadMiddleware = multer({
    storage: multer.diskStorage({
        destination: config.uploadDir,
        filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 10 },
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname).slice(1).toUpperCase();
        if (!ALLOWED_EXT.includes(ext)) {
            cb(badRequest('Only PDF, DOCX, PPTX, ZIP, PNG or JPG files', 'INVALID_FILE_TYPE'));
            return;
        }
        cb(null, true);
    },
}).any();

export async function upload(req: Request, res: Response) {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw badRequest('Attach a file in the "file" field', 'NO_FILE');

    const saved = [];
    for (const f of files) {
        let ext = path.extname(f.originalname).slice(1).toUpperCase();
        if (ext === 'JPEG') ext = 'JPG';
        const r = await query(
            `INSERT INTO uploads (owner_id, file_name, file_type, mime_type, file_size_bytes, storage_name, url)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id AS "fileId", file_name AS "fileName", file_type AS "fileType",
                 file_size_bytes AS "fileSizeBytes", url, created_at AS "createdAt"`,
            [req.user!.id, f.originalname.slice(0, 255), ext, f.mimetype, f.size, f.filename, `/uploads/${f.filename}`]
        );
        saved.push(r.rows[0]);
    }
    res.status(201).json(saved.length === 1 ? saved[0] : { files: saved });
}
