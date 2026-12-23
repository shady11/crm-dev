import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { OmitType } from '@nestjs/mapped-types';
import { NormalizePhone } from '@/common/utils/phone.util';
import { CreateLeadDto } from '@/modules/leads/dto/create-lead.dto';

const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Where the account's new leads go. null clears it. */
export class InstagramRoutingDto {
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsUUID()
  branchId?: string | null;

  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsUUID()
  managerId?: string | null;
}

export class ConnectInstagramDto extends InstagramRoutingDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  accessToken!: string;
}

export enum InstagramFilter {
  UNANSWERED = 'UNANSWERED',
  NO_LEAD = 'NO_LEAD',
  LEAD = 'LEAD',
}

export class QueryInstagramConversationsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsEnum(InstagramFilter)
  filter?: InstagramFilter;
}

/** The lead form, except that people in Direct may not have given a number. */
export class CreateInstagramLeadDto extends OmitType(CreateLeadDto, [
  'phone',
] as const) {
  @IsOptional()
  @NormalizePhone()
  @IsString()
  @MinLength(5)
  phone?: string;
}

export class SendInstagramMessageDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  text!: string;
}
