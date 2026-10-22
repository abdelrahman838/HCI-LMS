import { Request, Response, NextFunction } from 'express';
import { healthService } from '../services/health.service';

export class HealthController {
  check(req: Request, res: Response, next: NextFunction): void {
    try {
      const status = healthService.getHealth();
      res.status(200).json(status);
    } catch (err) {
      next(err);
    }
  }
}

export const healthController = new HealthController();
