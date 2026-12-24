import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import {
  MAX_INSTALLMENTS,
  PaymentScheduleRowDto,
} from './generate-payment-schedule.dto';

export class UpdatePaymentScheduleRowDto extends PaymentScheduleRowDto {
  /** The installment this row changes; without it the row is a new one. */
  @IsOptional()
  @IsUUID()
  id?: string;
}

/**
 * The installments still open, as they should be from now on. One left out is
 * removed; those already paid stay as they are and aren't sent.
 */
export class UpdatePaymentScheduleDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_INSTALLMENTS)
  @ValidateNested({ each: true })
  @Type(() => UpdatePaymentScheduleRowDto)
  rows: UpdatePaymentScheduleRowDto[];
}
