import { Router } from 'express';
import * as c from '../controllers/auth.controller';
import { requireAuth } from '../middlewares/auth';
import { asyncHandler as h } from '../utils/http';

const router = Router();

router.post('/login', h(c.login));
router.post('/register', h(c.register));
router.get('/me', requireAuth, h(c.me));
router.post('/forgot-password', h(c.forgotPassword));
router.post('/reset-password', h(c.resetPassword));
router.post('/logout', h(c.logout));

export default router;
