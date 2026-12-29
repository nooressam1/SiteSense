import { ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaService } from './prisma/prisma.service.js';

describe('AppController', () => {
  let appController: AppController;
  let prisma: { checkReady: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    prisma = {
      checkReady: vi.fn().mockResolvedValue(undefined),
    };

    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });

  describe('health', () => {
    it('should return ok without hitting the database', () => {
      expect(appController.getHealth()).toEqual({ status: 'ok' });
      expect(prisma.checkReady).not.toHaveBeenCalled();
    });

    it('should return ready when the database responds', async () => {
      await expect(appController.getReady()).resolves.toEqual({
        status: 'ready',
        database: 'up',
      });
      expect(prisma.checkReady).toHaveBeenCalledTimes(1);
    });

    it('should throw ServiceUnavailableException when the database is unavailable', async () => {
      prisma.checkReady.mockRejectedValueOnce(new Error('DB down'));
      await expect(appController.getReady()).rejects.toThrow(
        ServiceUnavailableException,
      );
    });
  });
});
