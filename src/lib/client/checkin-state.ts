import {
	buildAssignedMemberSet,
	computeIsLate,
	isMemberExpectedForService,
	resolveClearedCheckInOutcome
} from '$lib/shared/attendance-rules';
import { normalizeMessengerHandle } from '$lib/shared/contact';
import type {
	AttendanceLogItem,
	BootstrapSnapshot,
	EventTypeItem,
	EventTypeMemberItem,
	HouseholdItem,
	MemberItem,
	QueuedMutationEntry,
	ServiceItem
} from '$lib/shared/types';

export type CheckInFilterMode = 'all' | 'unchecked' | 'present' | 'visitors';

export type ServiceViewOverride =
	| { kind: 'selected'; serviceId: string }
	| { kind: 'past_fallback' }
	| null;

export interface FamilyGroup {
	id: string;
	familyName: string;
	members: Array<MemberItem>;
}

export interface CheckInViewModel {
	householdNameById: Map<string, string>;
	assignedMemberIds: Set<string> | null;
	presentCount: number;
	predictedAbsentOnClose: number;
	filterCounts: { all: number; unchecked: number; present: number; visitors: number };
	fullHouseholdStats: Map<string, { total: number; present: number }>;
	filteredMembers: Array<MemberItem>;
	groupedFamilies: Array<FamilyGroup>;
}

export interface ProjectedCheckInState {
	households: Array<HouseholdItem>;
	members: Array<MemberItem>;
	logsByServiceAndMember: Map<string, AttendanceLogItem>;
}

export function logKey(serviceId: string, memberId: string): string {
	return `${serviceId}:${memberId}`;
}

/**
 * Purely projects pending offline outbox mutations on top of the server snapshot.
 * Guarantees instant optimistic feedback and prevents stale fetches from wiping local taps.
 */
export function projectCheckInState(
	snapshot: BootstrapSnapshot | null,
	outbox: Array<QueuedMutationEntry>
): ProjectedCheckInState {
	const households = snapshot ? [...snapshot.households] : [];
	const members = snapshot ? [...snapshot.members] : [];
	const servicesById = new Map<string, ServiceItem>(
		(snapshot?.services ?? []).map((s) => [s.id, s])
	);
	const logsByServiceAndMember = new Map<string, AttendanceLogItem>();

	if (snapshot) {
		for (const log of snapshot.attendanceLogs) {
			logsByServiceAndMember.set(logKey(log.serviceId, log.memberId), log);
		}
	}

	const householdIds = new Set(households.map((h) => h.id));
	const membersById = new Map(members.map((m) => [m.id, m]));
	const eventTypeMembers = snapshot?.eventTypeMembers ?? [];
	const assignedCache = new Map<string, Set<string> | null>();
	const getAssigned = (service: ServiceItem | undefined) => {
		if (!service) {return null;}
		if (!assignedCache.has(service.id)) {
			assignedCache.set(service.id, buildAssignedMemberSet(service, eventTypeMembers));
		}
		return assignedCache.get(service.id) ?? null;
	};

	for (const entry of outbox) {
		const mut = entry.mutation;
		if (mut.type === 'set_present' || mut.type === 'mark_late_present') {
			const service = servicesById.get(mut.serviceId);
			const isLate = computeIsLate(mut.type, service, mut.checkedInAt);

			logsByServiceAndMember.set(logKey(mut.serviceId, mut.memberId), {
				id: mut.mutationId,
				serviceId: mut.serviceId,
				memberId: mut.memberId,
				status: 'present',
				isLate,
				checkedInAt: mut.checkedInAt,
				updatedAt: entry.queuedAt
			});
		} else if (mut.type === 'clear_checkin') {
			const service = servicesById.get(mut.serviceId);
			const member = membersById.get(mut.memberId);
			const key = logKey(mut.serviceId, mut.memberId);
			const inferred = resolveClearedCheckInOutcome(member, service, getAssigned(service), false);
			if (inferred) {
				const existing = logsByServiceAndMember.get(key);
				if (existing) {
					logsByServiceAndMember.set(key, {
						...existing,
						status: inferred,
						isLate: 0,
						checkedInAt: null,
						updatedAt: entry.queuedAt
					});
				}
			} else {
				logsByServiceAndMember.delete(key);
			}
		} else if (mut.type === 'create_visitor_household') {
			const householdId = mut.householdId ?? null;
			const familyName = mut.familyName?.trim() || null;
			if (householdId && familyName && !householdIds.has(householdId)) {
				households.push({
					id: householdId,
					familyName,
					updatedAt: entry.queuedAt
				});
				householdIds.add(householdId);
			}

			const service = servicesById.get(mut.serviceId);
			const isLate = computeIsLate('set_present', service, mut.checkedInAt);

			for (const person of mut.members) {
				if (!membersById.has(person.id)) {
					const newMember: MemberItem = {
						id: person.id,
						householdId,
						fullName: person.fullName.trim(),
						role: person.role,
						contactNumber: person.contactNumber?.trim() || null,
						messengerHandle: normalizeMessengerHandle(person.messengerHandle),
						isActive: 1,
						updatedAt: entry.queuedAt
					};
					members.push(newMember);
					membersById.set(person.id, newMember);
				}

				logsByServiceAndMember.set(logKey(mut.serviceId, person.id), {
					id: `${mut.mutationId}:${person.id}`,
					serviceId: mut.serviceId,
					memberId: person.id,
					status: 'present',
					isLate,
					checkedInAt: mut.checkedInAt,
					updatedAt: entry.queuedAt
				});
			}
		}
	}

	households.sort((a, b) => a.familyName.localeCompare(b.familyName));
	members.sort((a, b) => a.fullName.localeCompare(b.fullName));

	return { households, members, logsByServiceAndMember };
}

/**
 * Folds newly committed mutations into the cached snapshot atomically as they leave
 * the outbox so UI state never flickers back to pre-tap state before refreshBootstrap completes.
 */
export function applyMutationsToSnapshot(
	snapshot: BootstrapSnapshot | null,
	entries: Array<QueuedMutationEntry>
): BootstrapSnapshot | null {
	if (!snapshot || entries.length === 0) {return snapshot;}
	const projected = projectCheckInState(snapshot, entries);
	return {
		...snapshot,
		households: projected.households,
		members: projected.members,
		attendanceLogs: Array.from(projected.logsByServiceAndMember.values())
	};
}

export interface DefaultServicePick {
	activeService: ServiceItem | null;
	suggestedEventType: EventTypeItem | null;
}

export interface ServiceSelectionResult {
	defaultPick: DefaultServicePick;
	activeService: ServiceItem | null;
	displayedService: ServiceItem | null;
	needsTodayBanner: boolean;
}

/**
 * Picks the best default service or suggested event type for `todayDate` (`YYYY-MM-DD`).
 */
export function pickDefaultService(
	services: Array<ServiceItem>,
	eventTypes: Array<EventTypeItem>,
	todayDate: string,
	weekday: number
): DefaultServicePick {
	const todaysOpen = services.find((s) => s.serviceDate === todayDate && s.status === 'open');
	if (todaysOpen) {
		return {
			activeService: todaysOpen,
			suggestedEventType: eventTypes.find((et) => et.id === todaysOpen.eventTypeId) ?? null
		};
	}

	const todaysAny = services.find((s) => s.serviceDate === todayDate);
	if (todaysAny) {
		return {
			activeService: todaysAny,
			suggestedEventType: eventTypes.find((et) => et.id === todaysAny.eventTypeId) ?? null
		};
	}

	const weekdayMatch =
		eventTypes.find((et) => et.defaultWeekday === weekday) ?? eventTypes[0] ?? null;
	const fallbackService = services.find((s) => s.status === 'open') ?? services[0] ?? null;

	return {
		activeService: fallbackService,
		suggestedEventType: weekdayMatch
	};
}

export function resolveServiceSelection(
	services: Array<ServiceItem>,
	eventTypes: Array<EventTypeItem>,
	todayDate: string,
	weekday: number,
	override: ServiceViewOverride
): ServiceSelectionResult {
	const defaultPick = pickDefaultService(services, eventTypes, todayDate, weekday);
	const selected =
		override?.kind === 'selected'
			? services.find((s) => s.id === override.serviceId) ?? null
			: null;
	const activeService = selected ?? defaultPick.activeService;
	const needsTodayBanner = Boolean(
		defaultPick.suggestedEventType && !services.some((s) => s.serviceDate === todayDate)
	);
	const displayedService = selected
		? activeService
		: needsTodayBanner && override?.kind !== 'past_fallback'
			? null
			: activeService;

	return { defaultPick, activeService, displayedService, needsTodayBanner };
}

export function buildCheckInViewModel(input: {
	households: Array<HouseholdItem>;
	members: Array<MemberItem>;
	logsMap: Map<string, AttendanceLogItem>;
	service: ServiceItem | null;
	eventTypeMembers: Array<EventTypeMemberItem>;
	searchQuery: string;
	filterMode: CheckInFilterMode;
}): CheckInViewModel {
	const { households, members, logsMap, service, eventTypeMembers, searchQuery, filterMode } = input;
	const householdNameById = new Map(households.map((h) => [h.id, h.familyName]));

	const assignedMemberIds = service
		? buildAssignedMemberSet(service, eventTypeMembers)
		: null;

	const getLog = (memberId: string) =>
		service ? logsMap.get(logKey(service.id, memberId)) : undefined;

	let presentCount = 0;
	let predictedAbsentOnClose = 0;
	let unchecked = 0;
	let present = 0;
	let visitors = 0;

	const rosterScopeMembers: Array<MemberItem> = [];
	const fullHouseholdStats = new Map<string, { total: number; present: number }>();

	for (const m of members) {
		const log = getLog(m.id);
		const isPresent = log?.status === 'present';
		if (isPresent) {presentCount += 1;}

		if (
			service &&
			service.closeBehavior === 'infer_absent' &&
			!log &&
			isMemberExpectedForService(m, service, assignedMemberIds)
		) {
			predictedAbsentOnClose += 1;
		}

		if (assignedMemberIds && !assignedMemberIds.has(m.id) && !isPresent) {continue;}
		rosterScopeMembers.push(m);

		if (isPresent) {present += 1;}
		else {unchecked += 1;}
		if (m.role !== 'member') {visitors += 1;}

		const key = m.householdId ?? '__individuals__';
		const cur = fullHouseholdStats.get(key) ?? { total: 0, present: 0 };
		cur.total += 1;
		if (isPresent) {cur.present += 1;}
		fullHouseholdStats.set(key, cur);
	}

	const q = searchQuery.trim().toLowerCase();
	const hasQuery = q.length > 0;
	const filteredMembers = members.filter((m) => {
		const log = getLog(m.id);
		if (!hasQuery && filterMode !== 'visitors' && assignedMemberIds && !assignedMemberIds.has(m.id) && log?.status !== 'present') {
			return false;
		}
		if (hasQuery) {
			const fam = (m.householdId ? householdNameById.get(m.householdId) : '') ?? '';
			if (!m.fullName.toLowerCase().includes(q) && !fam.toLowerCase().includes(q)) {return false;}
		}
		if (filterMode === 'present') {return log?.status === 'present';}
		if (filterMode === 'unchecked') {return log?.status !== 'present';}
		if (filterMode === 'visitors') {return m.role !== 'member';}
		return true;
	});

	const groups = new Map<string, Array<MemberItem>>();
	const individuals: Array<MemberItem> = [];
	for (const m of filteredMembers) {
		if (!m.householdId) {
			individuals.push(m);
			continue;
		}
		const list = groups.get(m.householdId) ?? [];
		list.push(m);
		groups.set(m.householdId, list);
	}

	const groupedFamilies: Array<FamilyGroup> = Array.from(groups.entries())
		.map(([householdId, groupMembers]) => ({
			id: householdId,
			familyName: householdNameById.get(householdId) ?? 'Family',
			members: groupMembers
		}))
		.sort((a, b) => a.familyName.localeCompare(b.familyName));

	if (individuals.length > 0) {
		groupedFamilies.push({
			id: '__individuals__',
			familyName: 'Individuals',
			members: individuals
		});
	}

	return {
		householdNameById,
		assignedMemberIds,
		presentCount,
		predictedAbsentOnClose,
		filterCounts: { all: rosterScopeMembers.length, unchecked, present, visitors },
		fullHouseholdStats,
		filteredMembers,
		groupedFamilies
	};
}
