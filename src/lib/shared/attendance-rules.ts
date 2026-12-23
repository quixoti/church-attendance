import type { EventTypeMemberItem, MemberItem, ServiceItem } from './types';

type ServiceRuleShape = Pick<
	ServiceItem,
	'status' | 'closeBehavior' | 'includeRegularVisitors' | 'audienceScope' | 'eventTypeId'
>;

type MemberRuleShape = Pick<MemberItem, 'id' | 'role'> & { isActive?: number };

export function computeIsLate(
	mutationType: 'set_present' | 'mark_late_present',
	service: Pick<ServiceItem, 'status' | 'closedAt'> | undefined,
	checkedInAt: string
): 0 | 1 {
	if (mutationType === 'mark_late_present') {return 1;}
	if (!service || service.status !== 'closed' || service.closedAt === null) {return 0;}
	return checkedInAt > service.closedAt ? 1 : 0;
}

export function buildAssignedMemberSet(
	service: Pick<ServiceItem, 'audienceScope' | 'eventTypeId'> | undefined,
	eventTypeMembers: Array<EventTypeMemberItem>
): Set<string> | null {
	if (!service || service.audienceScope !== 'assigned_group') {
		return null;
	}
	const assigned = new Set<string>();
	for (const etm of eventTypeMembers) {
		if (etm.eventTypeId === service.eventTypeId) {
			assigned.add(etm.memberId);
		}
	}
	return assigned;
}

export function isMemberExpectedForService(
	member: MemberRuleShape,
	service: Pick<ServiceItem, 'includeRegularVisitors' | 'audienceScope'>,
	assignedMemberIds: Set<string> | null
): boolean {
	if (member.isActive !== undefined && member.isActive !== 1) {return false;}
	const roleEligible =
		member.role === 'member' ||
		(service.includeRegularVisitors === 1 && member.role === 'regular_visitor');
	if (!roleEligible) {return false;}
	if (service.audienceScope === 'assigned_group' && assignedMemberIds) {
		return assignedMemberIds.has(member.id);
	}
	return true;
}

/**
 * Resolves the inferred status when closing an `infer_absent` Service for an unchecked person.
 * Returns `null` when the person is not tracked for inferred absence (e.g. `present_only`,
 * `first_timer`, non-opted-in `regular_visitor`, inactive, or outside an `assigned_group`).
 */
export function resolveInferredOutcome(
	member: MemberRuleShape | undefined,
	service: Pick<ServiceItem, 'closeBehavior' | 'includeRegularVisitors' | 'audienceScope'> | undefined,
	assignedMemberIds: Set<string> | null,
	isSnoozed = false
): 'absent' | 'excused' | null {
	if (!member || !service || service.closeBehavior !== 'infer_absent') {return null;}
	if (!isMemberExpectedForService(member, service, assignedMemberIds)) {return null;}
	return isSnoozed ? 'excused' : 'absent';
}

/**
 * Resolves the resulting status when clearing a Check-In mutation.
 * - On an `open` Service, always returns `null` (delete the log).
 * - On a `closed` Service, returns `'excused'` / `'absent'` only for eligible people
 *   under `infer_absent`, or `null` (delete the log) otherwise.
 */
export function resolveClearedCheckInOutcome(
	member: MemberRuleShape | undefined,
	service: ServiceRuleShape | undefined,
	assignedMemberIds: Set<string> | null,
	isSnoozed = false
): 'absent' | 'excused' | null {
	if (!service || service.status !== 'closed') {return null;}
	return resolveInferredOutcome(member, service, assignedMemberIds, isSnoozed);
}
