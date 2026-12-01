import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config/index.js';
import { dbAsync } from '../database/db.js';

export interface AuthRequest extends Request {
  user?: {
    id: number;
    email: string;
  };
}

export async function authenticateJWT(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ success: false, message: 'Access token is missing or invalid' });
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, config.jwtSecret) as { id: number; email: string };

    // Ensure user exists in SQLite (auto-restore after ephemeral host redeploy)
    let dbUser = await dbAsync.get<{ id: number; email: string }>(
      'SELECT id, email FROM users WHERE id = ?',
      [decoded.id]
    );

    if (!dbUser && decoded.email) {
      const byEmail = await dbAsync.get<{ id: number; email: string }>(
        'SELECT id, email FROM users WHERE email = ?',
        [decoded.email]
      );

      if (byEmail) {
        dbUser = byEmail;
      } else {
        const today = new Date().toISOString().split('T')[0];
        const fallbackName = decoded.email.split('@')[0] || 'Student';
        const defaultAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(
          fallbackName
        )}&background=5B5FEF&color=fff`;

        await dbAsync.run(
          `INSERT OR IGNORE INTO users (id, email, password_hash, full_name, avatar_url, daily_goal_minutes, streak_count, last_active_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            decoded.id,
            decoded.email,
            '$2b$10$restoredsessionplaceholderhash',
            fallbackName,
            defaultAvatar,
            15,
            1,
            today
          ]
        );
        dbUser = await dbAsync.get<{ id: number; email: string }>(
          'SELECT id, email FROM users WHERE email = ?',
          [decoded.id]
        );
      }
    }

    req.user = dbUser || decoded;
    next();
  } catch {
    res.status(403).json({ success: false, message: 'Token has expired or is invalid' });
    return;
  }
}
