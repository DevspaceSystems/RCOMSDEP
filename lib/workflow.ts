import type { SupabaseClient } from "@supabase/supabase-js";

export type WorkflowResolver = { type: string; value?: string };
export type WorkflowStage = {
  label: string;
  resolvers: WorkflowResolver[];
  required_comment?: boolean;
  allowedDecisions?: string[];
};

type ProfileLite = {
  id: string;
  first_name: string;
  last_name: string;
  department_id: number | null;
  manager_id: string | null;
};

type InstanceRow = {
  id: number;
  definition_id: number;
  module: string;
  request_type: string;
  title: string;
  status: string;
  current_stage: number;
  record_kind: string;
  record_id: string;
  initiator_id: string;
  owner_user_id: string;
  department_id: number | null;
};

export function linkFor(recordKind: string, recordId: string) {
  if (recordKind === "memo") return `/memos/${recordId}`;
  return `/approvals`;
}

async function getDefinition(admin: SupabaseClient, id: number) {
  const { data, error } = await admin.from("workflow_definitions").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function getDefinitionFor(admin: SupabaseClient, module: string, requestType: string) {
  const { data, error } = await admin
    .from("workflow_definitions")
    .select("*")
    .eq("module", module)
    .eq("request_type", requestType.trim().toLowerCase())
    .eq("status", "published")
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

function stagesOf(definition: { stages: unknown } | null): WorkflowStage[] {
  if (!definition?.stages) return [];
  if (Array.isArray(definition.stages)) return definition.stages as WorkflowStage[];
  try {
    const parsed = JSON.parse(String(definition.stages));
    return Array.isArray(parsed) ? (parsed as WorkflowStage[]) : [];
  } catch {
    return [];
  }
}

async function getProfile(admin: SupabaseClient, id: string): Promise<ProfileLite | null> {
  const { data } = await admin
    .from("profiles")
    .select("id, first_name, last_name, department_id, manager_id")
    .eq("id", id)
    .maybeSingle();
  return (data as ProfileLite | null) ?? null;
}

async function getDelegateFor(admin: SupabaseClient, ownerId: string) {
  const now = new Date().toISOString();
  const { data } = await admin
    .from("delegations")
    .select("delegate_user_id")
    .eq("owner_user_id", ownerId)
    .eq("revoked", false)
    .lte("starts_at", now)
    .or(`ends_at.is.null,ends_at.gte.${now}`)
    .order("starts_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.delegate_user_id ? String(data.delegate_user_id) : null;
}

async function idsWithRole(admin: SupabaseClient, roleName: string) {
  const { data, error } = await admin
    .from("user_roles")
    .select("user_id, roles!inner(name)")
    .eq("roles.name", roleName);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => String(row.user_id));
}

export async function resolveApprovers(
  admin: SupabaseClient,
  initiatorId: string,
  resolver: WorkflowResolver,
): Promise<string[]> {
  const profile = await getProfile(admin, initiatorId);
  if (!profile) return [];

  switch (resolver.type) {
    case "user":
      return resolver.value ? [String(resolver.value)] : [];

    case "role":
      return resolver.value ? idsWithRole(admin, resolver.value) : [];

    case "manager": {
      if (!profile.manager_id) return [];
      const delegate = await getDelegateFor(admin, profile.manager_id);
      return [delegate ?? profile.manager_id];
    }

    case "hod": {
      if (!profile.department_id) return [];
      const { data: dept } = await admin
        .from("departments")
        .select("head_user_id")
        .eq("id", profile.department_id)
        .maybeSingle();
      if (!dept?.head_user_id) return [];
      const delegate = await getDelegateFor(admin, String(dept.head_user_id));
      return [delegate ?? String(dept.head_user_id)];
    }

    case "manager_or_hod": {
      const out: string[] = [];
      if (profile.manager_id) out.push(profile.manager_id);
      if (profile.department_id) {
        const { data: dept } = await admin
          .from("departments")
          .select("head_user_id")
          .eq("id", profile.department_id)
          .maybeSingle();
        if (dept?.head_user_id) out.push(String(dept.head_user_id));
      }
      const mapped: string[] = [];
      for (const id of [...new Set(out)]) {
        const delegate = await getDelegateFor(admin, id);
        mapped.push(delegate ?? id);
      }
      return [...new Set(mapped)];
    }

    case "delegate_of": {
      if (!resolver.value) return [];
      const delegate = await getDelegateFor(admin, String(resolver.value));
      return delegate ? [delegate] : [];
    }

    case "department": {
      if (!resolver.value) return [];
      const { data } = await admin
        .from("profiles")
        .select("id")
        .eq("department_id", Number(resolver.value))
        .eq("employment_status", "active");
      return (data ?? []).map((row) => String(row.id));
    }

    case "department_role": {
      const [code, roleName] = String(resolver.value ?? "").split("|");
      if (!code || !roleName) return [];
      const { data: dept } = await admin.from("departments").select("id").eq("code", code).maybeSingle();
      if (!dept) return [];
      const ids = await idsWithRole(admin, roleName);
      if (!ids.length) return [];
      const { data: scoped } = await admin
        .from("user_roles")
        .select("user_id, roles!inner(name)")
        .eq("roles.name", roleName)
        .eq("department_id", dept.id);
      return (scoped ?? []).map((row) => String(row.user_id));
    }

    default:
      return [];
  }
}

async function eligibleApprovers(admin: SupabaseClient, instance: InstanceRow, stage: WorkflowStage) {
  const approvers = new Set<string>();
  for (const resolver of stage.resolvers ?? []) {
    for (const id of await resolveApprovers(admin, instance.initiator_id, resolver)) {
      if (id) approvers.add(String(id));
    }
  }
  // Separation of duties: the initiator cannot approve their own request.
  return [...approvers].filter((id) => id !== instance.initiator_id);
}

export async function notifyUsers(
  admin: SupabaseClient,
  userIds: string[],
  payload: {
    type: string;
    entity: string;
    entityId: string;
    title: string;
    body?: string;
    link?: string;
  },
) {
  const unique = [...new Set(userIds)].filter(Boolean);
  if (!unique.length) return;
  const { error } = await admin.from("notifications").insert(
    unique.map((recipient) => ({
      recipient_user_id: recipient,
      type: payload.type,
      entity: payload.entity,
      entity_id: payload.entityId,
      title: payload.title,
      body: payload.body ?? null,
      link: payload.link ?? null,
    })),
  );
  if (error) console.error("notify failed", error.message);
}

export async function logAudit(
  admin: SupabaseClient,
  actor: { id: string; name: string },
  action: string,
  entity: string,
  entityId: string,
  after?: Record<string, unknown>,
) {
  await admin.from("audit_events").insert({
    actor_user_id: actor.id,
    actor_name: actor.name,
    action,
    entity,
    entity_id: entityId,
    after_json: after ?? null,
  });
}

async function assignStage(admin: SupabaseClient, instance: InstanceRow, stageIndex: number) {
  const definition = await getDefinition(admin, instance.definition_id);
  if (!definition) throw new Error("Workflow definition not found");
  const stages = stagesOf(definition);
  const stage = stages[stageIndex];

  if (!stage) {
    await admin
      .from("workflow_instances")
      .update({ status: "completed", updated_at: new Date().toISOString() })
      .eq("id", instance.id);
    return { completed: true, assignees: [] as string[] };
  }

  const approvers = await eligibleApprovers(admin, instance, stage);
  if (!approvers.length) {
    throw new Error(`Self-approval blocked or no approver resolvable at stage "${stage.label}"`);
  }

  const { error: actionError } = await admin.from("workflow_actions").insert(
    approvers.map((id) => ({
      instance_id: instance.id,
      stage: stageIndex,
      status: "pending",
      assigned_to_user_id: id,
    })),
  );
  if (actionError) throw new Error(actionError.message);

  await admin
    .from("workflow_instances")
    .update({ current_stage: stageIndex, owner_user_id: approvers[0], updated_at: new Date().toISOString() })
    .eq("id", instance.id);

  await notifyUsers(admin, approvers, {
    type: "workflow_assigned",
    entity: "workflow_instance",
    entityId: String(instance.id),
    title: `Needs action — ${stage.label}`,
    body: `${instance.title}: your action is needed at stage "${stage.label}"`,
    link: linkFor(instance.record_kind, instance.record_id),
  });

  return { completed: false, assignees: approvers };
}

export async function startWorkflow(
  admin: SupabaseClient,
  input: {
    module: string;
    requestType: string;
    title: string;
    recordKind: string;
    recordId: string | number;
    initiatorId: string;
    departmentId: number | null;
    meta?: Record<string, unknown>;
  },
) {
  const definition = await getDefinitionFor(admin, input.module, input.requestType);
  if (!definition) {
    throw new Error(`No published workflow for ${input.module}:${input.requestType}`);
  }
  const stages = stagesOf(definition);
  if (!stages.length) throw new Error("Workflow definition has no stages");

  const { data: inserted, error } = await admin
    .from("workflow_instances")
    .insert({
      definition_id: definition.id,
      module: input.module,
      request_type: input.requestType.trim().toLowerCase(),
      title: input.title,
      status: "in_progress",
      record_kind: input.recordKind,
      record_id: String(input.recordId),
      initiator_id: input.initiatorId,
      owner_user_id: input.initiatorId,
      department_id: input.departmentId,
      meta: input.meta ?? {},
    })
    .select("*")
    .single();
  if (error || !inserted) throw new Error(error?.message ?? "Could not start workflow");

  try {
    await assignStage(admin, inserted as InstanceRow, 0);
  } catch (assignError) {
    await admin.from("workflow_instances").delete().eq("id", inserted.id);
    throw assignError;
  }

  return inserted as InstanceRow;
}

async function advanceAfterDecision(admin: SupabaseClient, instance: InstanceRow) {
  const { data: actions } = await admin
    .from("workflow_actions")
    .select("*")
    .eq("instance_id", instance.id)
    .order("stage", { ascending: true });

  const current = (actions ?? []).filter((action) => Number(action.stage) === Number(instance.current_stage));
  const allDecided =
    current.length > 0 &&
    current.every((action) => ["approved", "rejected", "returned"].includes(String(action.status)));
  if (!allDecided) return { completed: false };

  const definition = await getDefinition(admin, instance.definition_id);
  const stages = stagesOf(definition);
  const nextStage = Number(instance.current_stage) + 1;

  if (nextStage >= stages.length) {
    await admin
      .from("workflow_instances")
      .update({ status: "completed", updated_at: new Date().toISOString() })
      .eq("id", instance.id);
    return { completed: true };
  }

  const result = await assignStage(admin, instance, nextStage);
  return { completed: result.completed };
}

export async function actOnWorkflow(
  admin: SupabaseClient,
  actor: { id: string; name: string },
  actionId: number,
  decision: string,
  comment = "",
) {
  const { data: action } = await admin
    .from("workflow_actions")
    .select("*")
    .eq("id", actionId)
    .eq("status", "pending")
    .maybeSingle();

  if (!action) throw new Error("Action is not pending or does not exist");
  if (String(action.assigned_to_user_id) !== actor.id) {
    throw new Error("Not assigned to this action");
  }

  const { data: instanceData } = await admin
    .from("workflow_instances")
    .select("*")
    .eq("id", action.instance_id)
    .maybeSingle();
  if (!instanceData) throw new Error("Workflow instance not found");
  const instance = instanceData as InstanceRow;

  const definition = await getDefinition(admin, instance.definition_id);
  const stage = stagesOf(definition)[Number(action.stage)];
  if (!stage) throw new Error("Workflow stage missing");

  const needsComment =
    ((stage.required_comment === true || decision === "reject" || decision === "return") && !comment.trim());
  if (needsComment) throw new Error("A comment is required for this decision");
  if (stage.allowedDecisions && !stage.allowedDecisions.includes(decision)) {
    throw new Error("Decision not allowed at this stage");
  }

  const statusMap: Record<string, string> = {
    approve: "approved",
    reject: "rejected",
    return: "returned",
    forward: "forwarded",
    cancel: "cancelled",
  };
  const actionStatus = statusMap[decision];
  if (!actionStatus) throw new Error("Unsupported decision");

  const { error: updateError } = await admin
    .from("workflow_actions")
    .update({
      status: actionStatus,
      acted_by_user_id: actor.id,
      decision,
      comment: comment.slice(0, 400),
      acted_at: new Date().toISOString(),
    })
    .eq("id", actionId);
  if (updateError) throw new Error(updateError.message);

  let completed = false;

  if (decision === "approve") {
    const result = await advanceAfterDecision(admin, instance);
    completed = result.completed;
  } else if (decision === "reject") {
    await admin
      .from("workflow_instances")
      .update({ status: "rejected", updated_at: new Date().toISOString() })
      .eq("id", instance.id);
    await notifyUsers(admin, [instance.initiator_id], {
      type: "workflow_rejected",
      entity: "workflow_instance",
      entityId: String(instance.id),
      title: "Request rejected",
      body: `${stage.label}${comment ? `: ${comment.slice(0, 100)}` : ""}`,
      link: linkFor(instance.record_kind, instance.record_id),
    });
  } else if (decision === "return") {
    // Close the assigned stage; the initiator resubmits and starts a new run.
    await admin
      .from("workflow_instances")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", instance.id);
    await notifyUsers(admin, [instance.initiator_id], {
      type: "workflow_returned",
      entity: "workflow_instance",
      entityId: String(instance.id),
      title: "Request returned for changes",
      body: `${stage.label}${comment ? `: ${comment.slice(0, 100)}` : ""}`,
      link: linkFor(instance.record_kind, instance.record_id),
    });
  } else if (decision === "cancel") {
    await admin
      .from("workflow_instances")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", instance.id);
  }

  await logAudit(admin, actor, "workflow_action", "workflow_action", String(actionId), {
    decision,
    comment: comment.slice(0, 400),
  });

  return { instanceStatus: completed ? "completed" : decision === "reject" ? "rejected" : instance.status };
}

/**
 * Propagate the workflow instance status back to the record it controls.
 * Returns the derived record status when the record kind is supported.
 */
export async function syncRecordStatus(admin: SupabaseClient, instanceId: number) {
  const { data: instance } = await admin
    .from("workflow_instances")
    .select("id, record_kind, record_id, status, current_stage")
    .eq("id", instanceId)
    .maybeSingle();
  if (!instance) return null;

  const status =
    instance.status === "completed"
      ? "approved"
      : instance.status === "rejected"
        ? "rejected"
        : instance.status === "cancelled"
          ? "returned"
          : "submitted";

  if (instance.record_kind === "memo") {
    await admin
      .from("memos")
      .update({ status, current_stage: Number(instance.current_stage ?? 0) })
      .eq("id", Number(instance.record_id));
  }

  return status;
}

export type ApprovalItem = {
  actionId: number;
  instanceId: number;
  stage: number;
  createdAt: string;
  module: string;
  requestType: string;
  title: string;
  recordKind: string;
  recordId: string;
  initiatorId: string;
  departmentId: number | null;
};

export async function getApprovalInbox(admin: SupabaseClient, userId: string): Promise<ApprovalItem[]> {
  const { data: actions, error } = await admin
    .from("workflow_actions")
    .select("id, instance_id, stage, created_at")
    .eq("status", "pending")
    .eq("assigned_to_user_id", userId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  if (!actions?.length) return [];

  const instanceIds = [...new Set(actions.map((action) => Number(action.instance_id)))];
  const { data: instances } = await admin
    .from("workflow_instances")
    .select("*")
    .in("id", instanceIds)
    .eq("status", "in_progress");

  const map = new Map((instances ?? []).map((instance) => [Number(instance.id), instance]));
  return actions
    .filter((action) => map.has(Number(action.instance_id)))
    .map((action) => {
      const instance = map.get(Number(action.instance_id))!;
      return {
        actionId: Number(action.id),
        instanceId: Number(action.instance_id),
        stage: Number(action.stage),
        createdAt: String(action.created_at),
        module: String(instance.module),
        requestType: String(instance.request_type),
        title: String(instance.title),
        recordKind: String(instance.record_kind),
        recordId: String(instance.record_id),
        initiatorId: String(instance.initiator_id),
        departmentId: instance.department_id ? Number(instance.department_id) : null,
      };
    });
}

export async function getInstanceView(admin: SupabaseClient, instanceId: number) {
  const { data: instance } = await admin
    .from("workflow_instances")
    .select("*")
    .eq("id", instanceId)
    .maybeSingle();
  if (!instance) return null;

  const definition = await getDefinition(admin, instance.definition_id);
  const stages = stagesOf(definition);

  const { data: actions } = await admin
    .from("workflow_actions")
    .select("*")
    .eq("instance_id", instanceId)
    .order("stage", { ascending: true })
    .order("id", { ascending: true });

  const userIds = [
    ...new Set(
      (actions ?? []).flatMap((action) => [action.assigned_to_user_id, action.acted_by_user_id]).filter(Boolean).map(String),
    ),
  ];

  let names = new Map<string, string>();
  if (userIds.length) {
    const { data: profiles } = await admin
      .from("profiles")
      .select("id, first_name, last_name")
      .in("id", userIds);
    names = new Map(
      (profiles ?? []).map((profile) => [
        String(profile.id),
        `${profile.first_name} ${profile.last_name}`.trim(),
      ]),
    );
  }

  return {
    instance,
    definition,
    stages,
    actions: (actions ?? []).map((action) => ({
      ...action,
      assigned_name: names.get(String(action.assigned_to_user_id)) ?? "Unknown",
      actor_name: action.acted_by_user_id ? names.get(String(action.acted_by_user_id)) ?? "Unknown" : null,
    })),
  };
}
