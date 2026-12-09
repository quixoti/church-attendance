export type UserRole = 'usher' | 'admin';
export type MemberRole = 'member' | 'regular_visitor' | 'first_timer';
export type AttendanceStatus = 'present' | 'absent' | 'excused';
export type CloseBehavior = 'infer_absent' | 'present_only';
export type StreakMode = 'none' | 'main_streak' | 'own_streak';
export type AudienceScope = 'all_eligible' | 'assigned_group';

export interface ClientUser {
	id: string;
	email: string;
	displayName: string;
	role: UserRole;
}

export interface HouseholdItem {
	id: string;
	familyName: string;
	updatedAt: string;
}

export interface MemberItem {
	id: string;
	householdId: string | null;
	fullName: string;
	role: MemberRole;
	contactNumber: string | null;
	messengerHandle: string | null;
	isActive: number;
	updatedAt: string;
}

export interface EventTypeItem {
	id: string;
	name: string;
	color: string;
	defaultWeekday: number | null;
	closeBehavior: CloseBehavior;
	streakMode: StreakMode;
	streakThreshold: number;
	includeRegularVisitors: number;
	audienceScope: AudienceScope;
	sortOrder: number;
}

export interface EventTypeMemberItem {
	eventTypeId: string;
	memberId: string;
}

export interface ServiceItem {
	id: string;
	eventTypeId: string;
	eventTypeName: string;
	eventColor: string;
	closeBehavior: CloseBehavior;
	streakMode: StreakMode;
	includeRegularVisitors: number;
	audienceScope: AudienceScope;
	serviceDate: string;
	title: string | null;
	status: 'open' | 'closed';
	closedAt: string | null;
	createdAt: string;
}

export interface AttendanceLogItem {
	id: string;
	serviceId: string;
	memberId: string;
	status: AttendanceStatus;
	isLate: number;
	checkedInAt: string | null;
	updatedAt: string;
}

export interface BootstrapSnapshot {
	user: ClientUser;
	households: Array<HouseholdItem>;
	members: Array<MemberItem>;
	eventTypes: Array<EventTypeItem>;
	eventTypeMembers: Array<EventTypeMemberItem>;
	services: Array<ServiceItem>;
	attendanceLogs: Array<AttendanceLogItem>;
	syncedAt: string;
}

export type ClientAttendanceMutation =
	| {
			mutationId: string;
			type: 'set_present';
			serviceId: string;
			memberId: string;
			checkedInAt: string;
	  }
	| {
			mutationId: string;
			type: 'mark_late_present';
			serviceId: string;
			memberId: string;
			checkedInAt: string;
	  }
	| {
			mutationId: string;
			type: 'clear_checkin';
			serviceId: string;
			memberId: string;
	  }
	| {
			mutationId: string;
			type: 'create_visitor_household';
			serviceId: string;
			checkedInAt: string;
			householdId?: string | null;
			familyName?: string | null;
			members: Array<{
				id: string;
				fullName: string;
				role: 'first_timer' | 'regular_visitor';
				contactNumber?: string | null;
				messengerHandle?: string | null;
			}>;
	  };

export type AttendanceMutation = ClientAttendanceMutation;

export interface QueuedMutationEntry {
	id: string;
	queuedAt: string;
	mutation: ClientAttendanceMutation;
}

export interface AbsenteeStreakRow {
	memberId: string;
	fullName: string;
	householdId: string | null;
	familyName: string | null;
	contactNumber: string | null;
	messengerHandle: string | null;
	streakKey: string;
	eventTypeId: string | null;
	eventTypeName: string;
	eventColor: string;
	consecutiveAbsent: number;
	streakThreshold: number;
	latestMissedServiceId: string;
	latestMissedDate: string;
	lastAttendedDate: string | null;
}

export interface FirstTimerWelcomeRow {
	memberId: string;
	fullName: string;
	householdId: string | null;
	familyName: string | null;
	contactNumber: string | null;
	messengerHandle: string | null;
	firstVisitServiceId: string;
	firstVisitDate: string;
	eventTypeName: string;
}

const MEMBER_ROLE_LABELS: Record<MemberRole, string> = {
	member: 'Member',
	regular_visitor: 'Regular Visitor',
	first_timer: 'First-Timer'
};

export function formatMemberRole(role: MemberRole): string {
	return MEMBER_ROLE_LABELS[role];
}
