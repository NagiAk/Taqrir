import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { TeamModule } from '../team/team.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { EmailVerificationService } from './email-verification.service.js';
import { PasswordService } from './password.service.js';
import { TwoFactorService } from './two-factor.service.js';
import { TokensService } from './tokens.service.js';

@Module({
  imports: [
    OrganizationsModule,
    TeamModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { issuer: 'taqrir-api' },
        verifyOptions: { issuer: 'taqrir-api' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokensService,
    PasswordService,
    TwoFactorService,
    EmailVerificationService,
    JwtAuthGuard,
  ],
  exports: [JwtAuthGuard, JwtModule, AuthService, TokensService],
})
export class AuthModule {}
