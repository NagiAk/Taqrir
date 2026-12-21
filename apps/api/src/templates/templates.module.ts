import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import {
  LibraryController,
  TemplateLibraryController,
} from './library.controller.js';
import { LibraryService } from './library.service.js';
import { TemplateBuilderService } from './template-builder.service.js';
import { TemplatesController } from './templates.controller.js';
import { TemplatesService } from './templates.service.js';

@Module({
  imports: [OrganizationsModule],
  controllers: [
    TemplatesController,
    TemplateLibraryController,
    LibraryController,
  ],
  providers: [TemplatesService, TemplateBuilderService, LibraryService],
  exports: [TemplatesService],
})
export class TemplatesModule {}
