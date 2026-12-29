import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Trimmed; an emptied field is cleared. */
const trimmedOrNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

/** "@kerege", "t.me/kerege" and "https://t.me/kerege" are all "kerege". */
const telegramUsername = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value.trim().replace(/^(https?:\/\/)?(t\.me\/|@)/i, '') || null
    : value;

export class SupportMessageDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  message!: string;
}

export class CreateSupportRequestDto extends SupportMessageDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  subject!: string;
}

/** WAITING: support owes an answer. ANSWERED: support wrote last. */
export const SUPPORT_FILTERS = ['WAITING', 'ANSWERED', 'CLOSED'] as const;
export type SupportFilter = (typeof SUPPORT_FILTERS)[number];

export class QuerySupportRequestsDto {
  @IsOptional()
  @IsIn(SUPPORT_FILTERS)
  filter?: SupportFilter;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

const PHONE = /^\+?[\d\s()-]{5,30}$/;
const given = (_: unknown, value: unknown) => value != null;

/** The whole set: a field left out or empty is cleared. */
export class SupportContactsDto {
  @Transform(trimmedOrNull)
  @ValidateIf(given)
  @Matches(PHONE, { message: 'phone must be a phone number' })
  phone?: string | null;

  @Transform(trimmedOrNull)
  @ValidateIf(given)
  @Matches(PHONE, { message: 'whatsapp must be a phone number' })
  whatsapp?: string | null;

  @Transform(telegramUsername)
  @ValidateIf(given)
  @Matches(/^[A-Za-z0-9_]{4,32}$/, {
    message: 'telegram must be a Telegram username',
  })
  telegram?: string | null;

  @Transform(trimmedOrNull)
  @ValidateIf(given)
  @IsEmail()
  email?: string | null;

  @Transform(trimmedOrNull)
  @ValidateIf(given)
  @IsString()
  @MaxLength(150)
  hours?: string | null;
}
