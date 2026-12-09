import type { MemberItem, ServiceItem } from './types';

export function computeIsLate(
	mutationType: 'set_present' | 'mark_late_present',
	service: Pick<ServiceItem, 'status' | 'closedAt'> | undefined,
	checkedInAt: string
): 0 | 1 {
	if (mutationType === 'mark_late_present') {return 1;}
	if (!service || service.status !== 'closed' || service.closedAt === null) {return 0;}
	return checkedInAt > service.closedAt ? 1 : 0;
}

export function isMemberExpectedForService(
	member: Pick<MemberItem, 'id' | 'role'>,
	service: Pick<ServiceItem, 'includeRegularVisitors' | 'audienceScope'>,
	assignedMemberIds: Set<string> | null
): boolean {
	const roleEligible =
		member.role === 'member' ||
		(service.includeRegularVisitors === 1 && member.role === 'regular_visitor');
	if (!roleEligible) {return false;}
	if (service.audienceScope === 'assigned_group' && assignedMemberIds) {
		return assignedMemberIds.has(member.id);
	}
	return true;
}
