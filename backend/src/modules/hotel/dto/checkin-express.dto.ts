import { IsEnum, IsNumber, IsOptional, Min } from 'class-validator';
import { MoyenPaiement } from '@prisma/client';
import { CreateReservationDto } from './create-reservation.dto';

export class CheckinExpressDto extends CreateReservationDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  montantPaye?: number;

  @IsOptional()
  @IsEnum(MoyenPaiement)
  moyenPaiement?: MoyenPaiement;
}
