import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import sharp from "sharp";
import { CurrentUser } from "../auth/current-user.decorator";
import { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { UserRole } from "./user.entity";
import { CandidateProfileService } from "./candidate-profile.service";
import { UpdateCandidateProfileDto } from "./dto/update-candidate-profile.dto";
import { CandidateFileScanService } from "./candidate-file-scan.service";
import {
  candidateDocumentMaximumBytes,
  validateCandidateDocument,
} from "./candidate-document-validation";

@Controller("candidate/profile")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CANDIDATE)
export class CandidateProfileController {
  constructor(
    private readonly profileService: CandidateProfileService,
    private readonly fileScan: CandidateFileScanService,
  ) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.profileService.get(user);
  }

  @Put()
  @Header("Cache-Control", "private, no-store")
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateCandidateProfileDto,
  ) {
    return this.profileService.update(user, dto);
  }

  @Post("photo")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 6 * 1024 * 1024 },
      fileFilter: (_request, file, callback) => {
        if (
          !["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)
        ) {
          callback(
            new BadRequestException(
              "Choose a JPEG, PNG, or WebP profile image.",
            ),
            false,
          );
          return;
        }
        callback(null, true);
      },
    }),
  )
  async uploadPhoto(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException("Choose a profile image to upload.");
    }
    let image: Buffer;
    try {
      image = await sharp(file.buffer, {
        failOn: "error",
        limitInputPixels: 20_000_000,
      })
        .rotate()
        .resize(512, 512, { fit: "cover", position: "centre" })
        .webp({ quality: 85 })
        .toBuffer();
    } catch (error) {
      throw new BadRequestException(
        "The image could not be decoded. Choose a valid JPEG, PNG, or WebP image.",
        { cause: error },
      );
    }
    await this.fileScan.scan(image);
    return this.profileService.uploadPhoto(user, image);
  }

  @Delete("photo")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  removePhoto(@CurrentUser() user: AuthenticatedUser) {
    return this.profileService.removePhoto(user);
  }

  @Post("resume")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: candidateDocumentMaximumBytes },
    }),
  )
  async uploadResume(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException("Choose a PDF or DOCX resume to upload.");
    }
    const document = validateCandidateDocument(
      file.buffer,
      file.mimetype,
      file.originalname,
    );
    await this.fileScan.scan(file.buffer);
    return this.profileService.uploadResume(
      user,
      file.buffer,
      file.originalname,
      document.mimeType,
    );
  }

  @Get("resume-versions")
  @Header("Cache-Control", "private, no-store")
  listResumeVersions(@CurrentUser() user: AuthenticatedUser) {
    return this.profileService.listResumeVersions(user);
  }

  @Get("resume/url")
  @Header("Cache-Control", "private, no-store")
  createResumeUrl(@CurrentUser() user: AuthenticatedUser) {
    return this.profileService.createResumeUrl(user);
  }

  @Get("resume-versions/:id/url")
  @Header("Cache-Control", "private, no-store")
  createResumeVersionUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseIntPipe) id: number,
  ) {
    return this.profileService.createResumeVersionUrl(user, id);
  }

  @Delete("resume-versions")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  deleteResumeHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.profileService.deleteResumeHistory(user);
  }

  @Post("resume-versions/:id/restore")
  @Header("Cache-Control", "private, no-store")
  restoreResumeVersion(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseIntPipe) id: number,
  ) {
    return this.profileService.restoreResumeVersion(user, id);
  }

  @Delete("resume")
  @Header("Cache-Control", "private, no-store")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  removeResume(@CurrentUser() user: AuthenticatedUser) {
    return this.profileService.removeResume(user);
  }
}
