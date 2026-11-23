import { Request, Response, NextFunction } from 'express';
import { DomainError } from '../models/enrollment.model';

interface PgError extends Error {
  code?: string;
  constraint?: string;
}

export function errorHandler(
  err: PgError,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof DomainError) {
    res.status(err.statusCode).json({ code: err.code, message: err.message });
    return;
  }

  // Unique constraint violation
  if (err.code === '23505') {
    if (err.constraint === 'users_email_key') {
      res.status(409).json({
        code: 'DUPLICATE_EMAIL',
        message: 'An account with this email already exists',
      });
      return;
    }
    if (err.constraint === 'courses_code_key') {
      res.status(409).json({
        code: 'DUPLICATE_COURSE_CODE',
        message: 'A course with this code already exists',
      });
      return;
    }
    if (err.constraint?.includes('quiz_attempts')) {
      res.status(409).json({
        code: 'QUIZ_ALREADY_SUBMITTED',
        message: 'You have already submitted this quiz',
      });
      return;
    }
    res.status(409).json({
      code: 'DUPLICATE_RECORD',
      message: 'This record already exists',
    });
    return;
  }

  // CHECK constraint violation
  if (err.code === '23514') {
    if (err.constraint?.includes('file_type')) {
      res.status(400).json({
        code: 'INVALID_FILE_TYPE',
        message: 'Only PDF, DOCX, PPTX or ZIP files',
      });
      return;
    }
    if (err.constraint?.includes('file_size')) {
      res.status(400).json({
        code: 'FILE_TOO_LARGE',
        message: 'File is larger than 25 MB',
      });
      return;
    }
    if (err.constraint === 'courses_check') {
      res.status(400).json({
        code: 'INVALID_DATES',
        message: 'End date must be after the start date',
      });
      return;
    }
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      message: 'Submitted values failed database validation rules',
    });
    return;
  }

  // Foreign key violation
  if (err.code === '23503') {
    res.status(404).json({
      code: 'REFERENCE_NOT_FOUND',
      message: 'Referenced user, course, or assignment does not exist',
    });
    return;
  }

  // Malformed UUID
  if (err.code === '22P02') {
    res.status(400).json({
      code: 'INVALID_ID',
      message: 'Invalid identifier format',
    });
    return;
  }

  console.error('Unhandled server error:', err);
  res.status(500).json({
    code: 'INTERNAL_SERVER_ERROR',
    message: 'Something went wrong',
  });
}