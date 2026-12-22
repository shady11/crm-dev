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
  ValidateIf,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { InstagramVerdict } from '@/generated/prisma/enums';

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
  @IsEnum(InstagramVerdict)
  verdict?: InstagramVerdict;
}

export class SendInstagramMessageDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  text!: string;
}
