import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { HomeMember } from "../homes/entities/home-member.entity";
import { Home } from "../homes/entities/home.entity";
import { User } from "../../users/user.entity";
import { NotificationsController } from "./controllers/notifications.controller";
import { PushToken } from "./entities/push-token.entity";
import { NOTIFICATIONS_REPOSITORY } from "./repo/notifications-repo/notifications.repository";
import { TypeormNotificationsRepository } from "./repo/notifications-repo/typeorm-notifications.repository";
import { FcmSender } from "./services/fcm-sender";
import { NotificationsService } from "./services/notifications.service";

@Module({
  imports: [TypeOrmModule.forFeature([PushToken, HomeMember, Home, User])],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    FcmSender,
    { provide: NOTIFICATIONS_REPOSITORY, useClass: TypeormNotificationsRepository },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
