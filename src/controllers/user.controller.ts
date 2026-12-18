import type { Request, Response } from 'express';
import type { CreateUserBody, UserIdParams } from '../schemas/user.schema';
import type { ChatService } from '../services/chat.service';
import type { UserService } from '../services/user.service';

export class UserController {
  constructor(
    private readonly userService: UserService,
    private readonly chatService: ChatService,
  ) {}

  createUser = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as CreateUserBody;
    const user = await this.userService.createUser(body);
    res.status(201).json({ user });
  };

  getUser = async (req: Request, res: Response): Promise<void> => {
    const { userId } = req.params as UserIdParams;
    const user = await this.userService.getUserById(userId);
    res.status(200).json({ user });
  };

  listUserChats = async (req: Request, res: Response): Promise<void> => {
    const { userId } = req.params as UserIdParams;
    const chats = await this.chatService.listUserChats(userId);
    res.status(200).json({ userId, chats });
  };
}
