import { Router } from 'express';
import { dictionaryController } from '../controllers/dictionary.controller.js';
import { authenticateJWT } from '../middleware/auth.js';

export const dictionaryRouter = Router();

dictionaryRouter.get('/search', authenticateJWT as any, dictionaryController.search as any);
dictionaryRouter.get('/history', authenticateJWT as any, dictionaryController.getHistory as any);
dictionaryRouter.delete('/history', authenticateJWT as any, dictionaryController.clearHistory as any);
dictionaryRouter.post('/save', authenticateJWT as any, dictionaryController.saveWord as any);
