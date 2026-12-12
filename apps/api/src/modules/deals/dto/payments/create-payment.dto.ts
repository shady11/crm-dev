import {
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

import { Type } from 'class-transformer';

import { PaymentMethod, PaymentType } from '@/generated/prisma/client';

export class CreatePaymentDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  amount: number;

  @IsEnum(PaymentMethod)
  paymentMethod: PaymentMethod;

  @IsEnum(PaymentType)
  paymentType: PaymentType;

  @IsDateString()
  paidAt: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  // FX: money handed over in another currency. Both or neither: `amount`
  // stays the credited figure in the company currency, these record what
  // the client actually paid. The rate is derived from the two.
  @ValidateIf((o: CreatePaymentDto) => o.receivedAmount != null)
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  receivedCurrency?: string;

  @ValidateIf((o: CreatePaymentDto) => o.receivedCurrency != null)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  receivedAmount?: number;
}
