import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiResponse, ApiParam } from '@nestjs/swagger';
import type { AuthUser } from '../../auth/AuthGuard';
import { UserService } from '../services/ProfileService';
import { User } from '../models/ProfileModel';
import { CreateUserDto, UpdateUserDto } from '../dto/profile.dto';

@ApiTags('profiles')
@Controller('users')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get()
  @ApiOperation({ summary: 'Obtener todos los usuarios' })
  @ApiResponse({ status: 200, description: 'Lista de usuarios', type: [User] })
  async getAllUsers(): Promise<User[]> {
    return await this.userService.getAllUsers();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener usuario por ID' })
  @ApiParam({ name: 'id', description: 'ID del usuario' })
  @ApiResponse({ status: 200, description: 'Usuario encontrado', type: User })
  @ApiResponse({ status: 404, description: 'Usuario no encontrado' })
  async getUserById(@Param('id') id: string): Promise<User> {
    return await this.userService.getUserById(id);
  }

  @Get('email/:email')
  @ApiOperation({ summary: 'Obtener usuario por email' })
  @ApiParam({ name: 'email', description: 'Email del usuario' })
  @ApiResponse({ status: 200, description: 'Usuario encontrado', type: User })
  @ApiResponse({ status: 404, description: 'Usuario no encontrado' })
  async getUserByEmail(@Param('email') email: string): Promise<User> {
    return await this.userService.getUserByEmail(email);
  }
  @Post()
  @ApiOperation({ summary: 'Crear un nuevo usuario' })
  @ApiResponse({
    status: 201,
    description: 'Usuario creado exitosamente',
    type: User,
  })
  @ApiResponse({ status: 400, description: 'Datos inválidos' })
  @ApiResponse({ status: 409, description: 'Email ya existe' })
  async createUser(
    @Body() userDto: CreateUserDto,
    @Req() req: { user?: Pick<AuthUser, 'isAdmin'> },
  ): Promise<User> {
    if (userDto.role && userDto.role !== 'USER' && !req.user?.isAdmin) {
      throw new ForbiddenException('Solo un administrador puede asignar roles');
    }
    const userData = {
      id: userDto.id,
      full_name: userDto.full_name,
      email: userDto.email,
      avatar_url: userDto.avatar_url,
      role: userDto.role,
    };
    return await this.userService.createUser(userData);
  }
  @Get(':id/export')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Exportar todos mis datos (portabilidad)',
    description:
      'Devuelve en JSON todo lo que GeoEntry guarda sobre el usuario. Solo el propio usuario.',
  })
  @ApiParam({ name: 'id', description: 'ID del usuario' })
  async exportUserData(@Param('id') id: string) {
    return await this.userService.exportUserData(id);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Actualizar un usuario' })
  @ApiParam({ name: 'id', description: 'ID del usuario' })
  @ApiResponse({
    status: 200,
    description: 'Usuario actualizado exitosamente',
    type: User,
  })
  @ApiResponse({ status: 404, description: 'Usuario no encontrado' })
  async updateUser(
    @Param('id') id: string,
    @Body() userDto: UpdateUserDto,
    @Req() req: { user?: Pick<AuthUser, 'isAdmin'> },
  ): Promise<User> {
    if (userDto.role !== undefined && !req.user?.isAdmin) {
      throw new ForbiddenException('Solo un administrador puede cambiar roles');
    }
    const userData: Partial<User> = {};
    if (userDto.full_name) userData.full_name = userDto.full_name;
    if (userDto.email) userData.email = userDto.email;
    if (userDto.avatar_url !== undefined)
      userData.avatar_url = userDto.avatar_url;
    if (userDto.role) userData.role = userDto.role;

    return await this.userService.updateUser(id, userData);
  }

  @Delete(':id')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Eliminar la cuenta y TODOS sus datos (irreversible)',
  })
  @ApiParam({ name: 'id', description: 'ID del usuario' })
  @ApiResponse({ status: 200, description: 'Usuario eliminado exitosamente' })
  @ApiResponse({ status: 404, description: 'Usuario no encontrado' })
  async deleteUser(@Param('id') id: string): Promise<void> {
    return await this.userService.deleteUser(id);
  }
}
