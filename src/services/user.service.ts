import { ConflictError, NotFoundError } from '../errors/app-error';
import type { CreateUserInput, IUserRepository } from '../repositories/user.repository';
import type { User } from '../types/chat.types';

export class UserService {
  constructor(private readonly userRepo: IUserRepository) {}

  async createUser(input: CreateUserInput): Promise<User> {
    try {
      return await this.userRepo.create(input);
    } catch (err) {
      if (err instanceof ConflictError) {
        throw err;
      }
      throw err;
    }
  }

  async getUserById(userId: string): Promise<User> {
    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw new NotFoundError(`User '${userId}' not found`);
    }
    return user;
  }
}
