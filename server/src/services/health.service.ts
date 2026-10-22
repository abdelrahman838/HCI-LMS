export interface HealthStatus {
  status: string;
  message: string;
  timestamp: string;
  uptime: number;
}

export class HealthService {
  getHealth(): HealthStatus {
    return {
      status: 'ok',
      message: 'Express backend is running healthy and connected!',
      timestamp: new Date().toISOString(),
      uptime: process.uptime()
    };
  }
}

export const healthService = new HealthService();
