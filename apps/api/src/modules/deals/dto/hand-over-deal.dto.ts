import { IsDateString, IsOptional, IsString, MaxLength } from 'class-validator';

/** Keys handed over to the buyer (акт приёма-передачи). */
export class HandOverDealDto {
  @IsDateString()
  handedOverAt: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}
