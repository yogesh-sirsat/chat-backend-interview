import express, { type Express } from 'express';
import { ChatController } from './controllers/chat.controller';
import { UserController } from './controllers/user.controller';
import { NotFoundError } from './errors/app-error';
import { errorHandler } from './middleware/error-handler';
import type { IChatRepository } from './repositories/chat.repository';
import type { IMessageRepository } from './repositories/firestore-chat.repository';
import type { IUserRepository } from './repositories/user.repository';
import { createChatRoutes } from './routes/chat.routes';
import { createUserRoutes } from './routes/user.routes';
import { ChatService } from './services/chat.service';
import { UserService } from './services/user.service';

export interface AppDependencies {
  userRepository: IUserRepository;
  chatRepository: IChatRepository;
  messageRepository: IMessageRepository;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.use(express.json({ limit: '64kb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  const userService = new UserService(deps.userRepository);
  const chatService = new ChatService(
    deps.userRepository,
    deps.chatRepository,
    deps.messageRepository,
  );

  const userController = new UserController(userService, chatService);
  const chatController = new ChatController(chatService);

  app.use(createUserRoutes(userController));
  app.use(createChatRoutes(chatController));

  app.use((req, _res, next) => {
    next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
  });

  app.use(errorHandler);

  return app;
}
