const BASE_URL = process.env.BASE_URL || 'http://localhost:5000';

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function request(path, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 15000);

  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    let data = null;
    const text = await response.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }

    return { status: response.status, data, text };
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error(`Request timed out after ${options.timeoutMs || 15000}ms for ${path}`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function getBodyValue(data, path) {
  if (!data || typeof data !== 'object') return undefined;
  const segments = path.split('.');
  let current = data;
  for (const segment of segments) {
    if (Array.isArray(current) && /^\\d+$/.test(segment)) {
      current = current[Number(segment)];
    } else if (current && typeof current === 'object' && segment in current) {
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

function findForbiddenKeys(value, path = '$', forbidden = ['assignedTechId', 'id', 'cost', 'actor']) {
  const leaks = [];

  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      leaks.push(...findForbiddenKeys(item, `${path}[${index}]`, forbidden));
    });
    return leaks;
  }

  if (!value || typeof value !== 'object') {
    return leaks;
  }

  for (const [key, nested] of Object.entries(value)) {
    if (forbidden.includes(key)) {
      leaks.push(`${path}.${key}`);
    }
    leaks.push(...findForbiddenKeys(nested, `${path}.${key}`, forbidden));
  }

  return leaks;
}

async function main() {
  const checks = [];
  const failures = [];

  const runCheck = async (name, fn) => {
    try {
      await fn();
      console.log(`✅ ${name}`);
      checks.push(name);
    } catch (error) {
      console.log(`❌ ${name}`);
      console.log(`   ${error.message}`);
      failures.push({ name, message: error.message });
    }
  };

  await runCheck('Health check', async () => {
    const res = await request('/api/health');
    assert(res.status === 200, `Expected 200 from /api/health but got ${res.status}`);
  });

  let adminToken = null;
  let technicianToken = null;
  let secondTechnicianToken = null;
  let createdAsset = null;
  let createdIssue = null;
  let assetHistory = null;
  let maintenanceId = null;

  await runCheck('Login as admin', async () => {
    const res = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@maintainiq.com', password: 'Password123!' },
    });
    assert(res.status === 200, `Expected 200 from admin login but got ${res.status}: ${JSON.stringify(res.data)}`);
    adminToken = res.data?.token;
    assert(typeof adminToken === 'string' && adminToken.length > 0, 'Admin login did not return a token');
  });

  await runCheck('Login as technician', async () => {
    const res = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'tech@maintainiq.com', password: 'Password123!' },
    });
    assert(res.status === 200, `Expected 200 from technician login but got ${res.status}: ${JSON.stringify(res.data)}`);
    technicianToken = res.data?.token;
    assert(typeof technicianToken === 'string' && technicianToken.length > 0, 'Technician login did not return a token');
  });

  await runCheck('GET /api/assets without token returns 401', async () => {
    const res = await request('/api/assets');
    assert(res.status === 401, `Expected 401 without token but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  await runCheck('Technician cannot create asset', async () => {
    const res = await request('/api/assets', {
      method: 'POST',
      headers: { Authorization: `Bearer ${technicianToken}` },
      body: {
        code: 'E2E-TECH-FAIL',
        name: 'Should Not Create',
        category: 'Testing',
        location: 'Nowhere',
        condition: 'Good',
      },
    });
    assert(res.status === 403, `Expected 403 for technician create asset but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  const assetCode = `E2E-TEST-${Date.now()}`;

  await runCheck('Admin creates a new test asset', async () => {
    const res = await request('/api/assets', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        code: assetCode,
        name: 'E2E Test Asset',
        category: 'Testing',
        location: 'QA Lab',
        condition: 'Good',
      },
    });
    assert(res.status === 201, `Expected 201 to create asset but got ${res.status}: ${JSON.stringify(res.data)}`);
    createdAsset = res.data?.asset || res.data;
    assert(createdAsset && createdAsset.id, 'Created asset response did not include an asset id');
  });

  await runCheck('Duplicate asset creation returns 409', async () => {
    const res = await request('/api/assets', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        code: assetCode,
        name: 'Duplicate E2E Asset',
        category: 'Testing',
        location: 'QA Lab',
        condition: 'Good',
      },
    });
    assert(res.status === 409, `Expected 409 for duplicate asset creation but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  await runCheck('Public asset endpoint masks sensitive keys', async () => {
    const res = await request(`/api/public/assets/${assetCode}`);
    assert(res.status === 200, `Expected 200 from public asset endpoint but got ${res.status}: ${JSON.stringify(res.data)}`);
    const leaks = findForbiddenKeys(res.data);
    assert(leaks.length === 0, `Forbidden keys leaked in public asset response: ${leaks.join(', ')}`);
  });

  await runCheck('Public asset endpoint returns 404 for unknown code', async () => {
    const res = await request('/api/public/assets/DOES-NOT-EXIST-XYZ');
    assert(res.status === 404, `Expected 404 for unknown public asset but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  await runCheck('Public asset endpoint rate limits burst requests', async () => {
    const responses = [];
    for (let i = 0; i < 22; i += 1) {
      const res = await request(`/api/public/assets/${assetCode}`);
      responses.push(res.status);
      await sleep(10);
    }
    const recentStatuses = responses.slice(-5);
    assert(recentStatuses.some((status) => status === 429), `Expected at least one 429 in the last burst responses, got ${recentStatuses.join(', ')}`);
  });

  await runCheck('AI triage returns structured triage data', async () => {
    const res = await request('/api/ai/triage', {
      method: 'POST',
      body: {
        assetCode,
        complaint: 'The air conditioning unit is making loud rattling noises and the airflow has dropped sharply.',
      },
    });
    assert(res.status === 200, `Expected 200 from AI triage but got ${res.status}: ${JSON.stringify(res.data)}`);
    const triage = res.data;
    assert(triage && typeof triage === 'object', 'AI triage response should be an object');
    assert(typeof triage.title === 'string' && triage.title.length > 0, 'AI triage response is missing title');
    assert(typeof triage.category === 'string' && triage.category.length > 0, 'AI triage response is missing category');
    assert(typeof triage.priority === 'string' && ['Low', 'Medium', 'High', 'Critical'].includes(triage.priority), `Unexpected AI triage priority: ${triage.priority}`);
    assert(Array.isArray(triage.possibleCauses) && triage.possibleCauses.length > 0, 'AI triage response is missing possibleCauses');
    assert(Array.isArray(triage.initialChecks) && triage.initialChecks.length > 0, 'AI triage response is missing initialChecks');
  });

  await runCheck('AI triage returns 404 for unknown asset', async () => {
    const res = await request('/api/ai/triage', {
      method: 'POST',
      body: {
        assetCode: 'DOES-NOT-EXIST-XYZ',
        complaint: 'It is broken',
      },
    });
    assert(res.status === 404, `Expected 404 for unknown asset in AI triage but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  await runCheck('Public issue reporting creates an issue', async () => {
    const res = await request('/api/public/issues', {
      method: 'POST',
      body: {
        assetCode,
        title: 'AC unit rattling loudly',
        description: 'The AC unit is making loud rattling noises and air flow has reduced significantly.',
        category: 'HVAC',
        priority: 'High',
        reporterName: 'QA Tester',
      },
    });
    assert([200, 201].includes(res.status), `Expected 200 or 201 from public issue creation but got ${res.status}: ${JSON.stringify(res.data)}`);
    createdIssue = res.data?.issue || res.data;
    assert(createdIssue && createdIssue.id, 'Issue creation response did not include an issue id');
    assert(createdIssue.issueNumber, 'Issue creation response did not include an issueNumber');
  });

  await runCheck('Asset status updates to IssueReported after reporting', async () => {
    const res = await request(`/api/assets/${createdAsset.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(res.status === 200, `Expected 200 to fetch asset but got ${res.status}: ${JSON.stringify(res.data)}`);
    const asset = res.data?.asset || res.data;
    assert(asset?.status === 'IssueReported', `Expected asset status IssueReported but got ${asset?.status}`);
  });

  await runCheck('Admin assigns issue to technician', async () => {
    const issueLookupRes = await request(`/api/issues/${createdIssue.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(issueLookupRes.status === 200, `Expected 200 to fetch issue but got ${issueLookupRes.status}: ${JSON.stringify(issueLookupRes.data)}`);
    const assignedTechnicianId = issueLookupRes.data?.assignedTech?.id || issueLookupRes.data?.assignedTechId || null;
    assert(assignedTechnicianId, 'Assigned technician id was not available after issue creation');

    const res = await request(`/api/issues/${createdIssue.id}/assign`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { technicianId: assignedTechnicianId },
    });
    assert(res.status === 200, `Expected 200 to assign issue but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  await runCheck('Issue assignment updates status to Assigned', async () => {
    const res = await request(`/api/issues/${createdIssue.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(res.status === 200, `Expected 200 to fetch updated issue but got ${res.status}: ${JSON.stringify(res.data)}`);
    const issue = res.data;
    assert(issue?.status === 'Assigned', `Expected issue status Assigned but got ${issue?.status}`);
  });

  await runCheck('Technician cannot skip to Resolved directly', async () => {
    const res = await request(`/api/issues/${createdIssue.id}/status`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${technicianToken}` },
      body: { status: 'Resolved' },
    });
    assert(res.status === 400, `Expected 400 when skipping directly to Resolved but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  await runCheck('Technician can move issue to InspectionStarted', async () => {
    const res = await request(`/api/issues/${createdIssue.id}/status`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${technicianToken}` },
      body: { status: 'InspectionStarted' },
    });
    assert(res.status === 200, `Expected 200 to set InspectionStarted but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  await runCheck('Technician can move issue to MaintenanceInProgress', async () => {
    const res = await request(`/api/issues/${createdIssue.id}/status`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${technicianToken}` },
      body: { status: 'MaintenanceInProgress' },
    });
    assert(res.status === 200, `Expected 200 to set MaintenanceInProgress but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  await runCheck('Technician cannot resolve without maintenance record', async () => {
    const res = await request(`/api/issues/${createdIssue.id}/status`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${technicianToken}` },
      body: { status: 'Resolved' },
    });
    assert(res.status === 400, `Expected 400 when resolving without maintenance but got ${res.status}: ${JSON.stringify(res.data)}`);
    const message = typeof res.data === 'string' ? res.data : res.data?.message || '';
    assert(/maintenance/i.test(message), `Expected a maintenance-related error message but got ${JSON.stringify(res.data)}`);
  });

  await runCheck('Register a second technician account', async () => {
    const secondEmail = `tech2-${Date.now()}@maintainiq.com`;
    const res = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Second Tech',
        email: secondEmail,
        password: 'Password123!',
        role: 'technician',
      },
    });
    assert(res.status === 201, `Expected 201 to register secondary technician but got ${res.status}: ${JSON.stringify(res.data)}`);
    const loginRes = await request('/api/auth/login', {
      method: 'POST',
      body: { email: secondEmail, password: 'Password123!' },
    });
    assert(loginRes.status === 200, `Expected 200 to login secondary technician but got ${loginRes.status}: ${JSON.stringify(loginRes.data)}`);
    secondTechnicianToken = loginRes.data?.token;
    assert(typeof secondTechnicianToken === 'string' && secondTechnicianToken.length > 0, 'Secondary technician login did not return a token');
  });

  await runCheck('Second technician cannot update another technician issue', async () => {
    const res = await request(`/api/issues/${createdIssue.id}/status`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${secondTechnicianToken}` },
      body: { status: 'Resolved' },
    });
    assert(res.status === 403, `Expected 403 from unauthorized technician update but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  await runCheck('Maintenance endpoint rejects negative cost', async () => {
    const res = await request(`/api/issues/${createdIssue.id}/maintenance`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${technicianToken}` },
      body: {
        findings: 'Loose fan belt observed',
        actionsTaken: 'Adjusted belt tension',
        cost: -10,
      },
    });
    assert(res.status === 400, `Expected 400 for negative maintenance cost but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  await runCheck('Maintenance endpoint accepts valid payload without files', async () => {
    const res = await request(`/api/issues/${createdIssue.id}/maintenance`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${technicianToken}` },
      body: {
        findings: 'Fan belt worn but functional',
        actionsTaken: 'Replaced worn belt and verified airflow',
        cost: 25,
      },
    });
    assert(res.status === 201, `Expected 201 for maintenance creation but got ${res.status}: ${JSON.stringify(res.data)}`);
    maintenanceId = res.data?.maintenance?.id || res.data?.id || null;
    assert(maintenanceId, 'Maintenance creation response did not include a maintenance id');
  });

  await runCheck('Issue can now be resolved after maintenance exists', async () => {
    const res = await request(`/api/issues/${createdIssue.id}/status`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${technicianToken}` },
      body: { status: 'Resolved' },
    });
    assert(res.status === 200, `Expected 200 to resolve issue after maintenance but got ${res.status}: ${JSON.stringify(res.data)}`);
  });

  await runCheck('Asset status updates to Operational after resolution', async () => {
    const res = await request(`/api/assets/${createdAsset.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(res.status === 200, `Expected 200 to fetch asset after resolution but got ${res.status}: ${JSON.stringify(res.data)}`);
    const asset = res.data?.asset || res.data;
    assert(asset?.status === 'Operational', `Expected asset status Operational but got ${asset?.status}`);
  });

  await runCheck('Asset history contains multiple descending entries', async () => {
    const res = await request(`/api/assets/${createdAsset.id}/history`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(res.status === 200, `Expected 200 to fetch asset history but got ${res.status}: ${JSON.stringify(res.data)}`);
    assetHistory = Array.isArray(res.data) ? res.data : [];
    assert(assetHistory.length >= 2, `Expected at least 2 history entries but found ${assetHistory.length}`);
    const timestamps = assetHistory.map((entry) => new Date(entry.timestamp).getTime());
    const isDescending = timestamps.every((ts, index) => index === 0 || ts <= timestamps[index - 1]);
    assert(isDescending, 'Asset history timestamps are not in descending order');
  });

  await runCheck('Dashboard summary exposes numeric metrics', async () => {
    const res = await request('/api/dashboard/summary', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(res.status === 200, `Expected 200 from dashboard summary but got ${res.status}: ${JSON.stringify(res.data)}`);
    const summary = res.data || {};
    for (const key of ['openIssues', 'criticalIssues', 'assetsUnderMaintenance', 'overdueForService']) {
      assert(typeof summary[key] === 'number', `Dashboard summary missing numeric value for ${key}: ${summary[key]}`);
    }
  });

  console.log('');
  console.log(`Summary: ${checks.length}/${checks.length + failures.length} checks passed`);
  if (failures.length > 0) {
    console.log('Failed checks:');
    failures.forEach((failure) => console.log(`- ${failure.name}: ${failure.message}`));
    process.exit(1);
  }

  console.log('All checks passed.');
  process.exit(0);
}

main().catch((error) => {
  console.error('❌ E2E script crashed');
  console.error(error.stack || error.message);
  process.exit(1);
});
