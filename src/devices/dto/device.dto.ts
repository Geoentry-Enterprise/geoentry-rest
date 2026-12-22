import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsUUID, IsOptional } from 'class-validator';

export class CreateDeviceDto {
  @ApiProperty({
    description: 'ID único del dispositivo (UUID). Si se omite, se genera uno.',
    required: false,
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ description: 'Nombre del dispositivo' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ description: 'Tipo de dispositivo' })
  @IsString()
  @IsNotEmpty()
  type: string;

  @ApiProperty({ description: 'ID del profile propietario' })
  @IsUUID()
  @IsNotEmpty()
  profile_id: string;
}

export class UpdateDeviceDto {
  @ApiProperty({ description: 'Nombre del dispositivo', required: false })
  @IsString()
  name?: string;

  @ApiProperty({ description: 'Tipo de dispositivo', required: false })
  @IsString()
  type?: string;

  @ApiProperty({ description: 'ID del profile propietario', required: false })
  @IsUUID()
  profile_id?: string;
}
