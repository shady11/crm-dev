import { Type } from 'class-transformer';
import {
  IsDefined,
  IsIn,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export const PUSH_LANGUAGES = ['ru', 'en', 'ky'] as const;

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

class PushKeysDto {
  @IsString()
  @MaxLength(200)
  @Matches(BASE64URL)
  p256dh: string;

  @IsString()
  @MaxLength(100)
  @Matches(BASE64URL)
  auth: string;
}

export class RemovePushSubscriptionDto {
  @IsString()
  @MaxLength(2000)
  endpoint: string;
}

export class SavePushSubscriptionDto extends RemovePushSubscriptionDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => PushKeysDto)
  keys: PushKeysDto;

  @IsIn(PUSH_LANGUAGES)
  language: (typeof PUSH_LANGUAGES)[number];
}
