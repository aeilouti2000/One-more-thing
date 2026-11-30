import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from "class-validator";

export class PushTokenDto {
  @IsString()
  @MaxLength(200)
  @Matches(/^Expo(nent)?PushToken\[[^\]]+\]$/)
  token: string;

  @IsIn(["en", "ar"])
  locale: "en" | "ar";

  /** The token this phone had before; removed when it rotates. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^Expo(nent)?PushToken\[[^\]]+\]$/)
  previousToken?: string;

  /** Android only: the phone's Firebase token, for pushes sent straight to Firebase. */
  @IsOptional()
  @IsString()
  @MaxLength(512)
  @Matches(/^[\w:-]+$/)
  deviceToken?: string;
}

export class RemovePushTokenDto {
  @IsString()
  @MaxLength(200)
  @Matches(/^Expo(nent)?PushToken\[[^\]]+\]$/)
  token: string;
}

/** Which kinds of list notification this person wants; omitted ones stay as they are. */
export class NotificationPrefsDto {
  @IsOptional()
  @IsBoolean()
  added?: boolean;

  @IsOptional()
  @IsBoolean()
  urgent?: boolean;

  @IsOptional()
  @IsBoolean()
  due?: boolean;

  @IsOptional()
  @IsBoolean()
  shopping?: boolean;

  @IsOptional()
  @IsBoolean()
  later?: boolean;
}
