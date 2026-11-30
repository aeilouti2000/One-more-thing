import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

@Entity("push_tokens")
export class PushToken {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ name: "user_id", type: "uuid" })
  userId: string;

  @Column({ unique: true })
  token: string;

  @Column({ type: "varchar", default: "en" })
  locale: string;

  /**
   * The phone's own Firebase token (Android only). "Anything missing?" goes
   * straight to Firebase with it, so the answer buttons show on a closed app.
   */
  @Column({ name: "fcm_token", type: "varchar", nullable: true })
  fcmToken: string | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt: Date;
}
