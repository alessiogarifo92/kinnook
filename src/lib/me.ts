export type Member = { id: string; name: string; color: string; removed: boolean }

/** Answer of `GET /me`. */
export type Me = {
  /** Who uses this device. */
  member: Member
  family: { id: string; name: string; currency: string; timezone: string }
  /** Everyone, in order of arrival. Removed members are still here because old expenses and events name them. */
  members: Member[]
}
