import {
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { setRefreshCookie } from '../auth/auth.controller.js';
import { AuthService } from '../auth/auth.service.js';
import { TokensService } from '../auth/tokens.service.js';
import { Public } from '../common/decorators.js';
import { clientInfo } from '../common/types.js';
import { DemoService } from './demo.service.js';

const demoLimit = () => Number(process.env.DEMO_RATE_LIMIT ?? 5);

@Controller('demo')
export class DemoController {
  constructor(
    private readonly demo: DemoService,
    private readonly tokens: TokensService,
    private readonly auth: AuthService,
  ) {}

  @Public()
  @Get()
  status() {
    return { enabled: this.demo.enabled };
  }

  @Public()
  @Throttle({ default: { limit: demoLimit, ttl: 3_600_000 } })
  @Post()
  @HttpCode(201)
  async open(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!this.demo.enabled)
      throw new NotFoundException('La démo n’est pas disponible.');
    const client = clientInfo(req);
    const { userId, email } = await this.demo.create(client);
    const session = await this.tokens.issue(userId, email, client);
    setRefreshCookie(res, session);
    return {
      accessToken: session.accessToken,
      user: await this.auth.me(userId),
    };
  }
}
