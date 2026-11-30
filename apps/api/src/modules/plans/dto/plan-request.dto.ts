import {IsEnum, IsOptional, IsString, MaxLength} from "class-validator";
import {PlanRequestStatus} from "@/generated/prisma/client";

/** A company asking to move to another plan. */
export class CreatePlanRequestDto {
    @IsString()
    @MaxLength(64)
    planId!: string;

    @IsOptional()
    @IsString()
    @MaxLength(1000)
    message?: string;
}

export class QueryPlanRequestsDto {
    @IsOptional()
    @IsEnum(PlanRequestStatus)
    status?: PlanRequestStatus;
}
