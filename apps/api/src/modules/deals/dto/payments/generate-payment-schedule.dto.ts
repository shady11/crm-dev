import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { Type } from 'class-transformer';

/** Thirty years of monthly payments: past any real plan, short of a typo. */
export const MAX_INSTALLMENTS = 360;

export class PaymentScheduleRowDto {
  @IsDateString()
  dueDate: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;
}

/**
 * Either `rows`, the payments exactly as agreed with the buyer (they must add
 * up to what is left to pay), or the terms of a plan in equal installments.
 * Given `rows`, the terms are not read.
 */
export class GeneratePaymentScheduleDto {
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_INSTALLMENTS)
  @ValidateNested({ each: true })
  @Type(() => PaymentScheduleRowDto)
  rows?: PaymentScheduleRowDto[];

  @ValidateIf((o: GeneratePaymentScheduleDto) => o.rows == null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_INSTALLMENTS)
  installments?: number;

  @ValidateIf((o: GeneratePaymentScheduleDto) => o.rows == null)
  @IsDateString()
  firstPaymentDate?: string;

  @IsOptional()
  @Type(() => Number)
  @Min(1)
  intervalMonths?: number = 1;
}
