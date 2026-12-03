// ==UserScript==
// @name         gitlab utilities
// @namespace    https://gitlab.bol.io/-/snippets/450
// @version      1.6.1
// @downloadURL  https://github.com/ralbuh/tampermonkey/raw/refs/heads/master/gitlab.user.js
// @updateURL    https://github.com/ralbuh/tampermonkey/raw/refs/heads/master/gitlab.user.js
// @description  Add merge/approve/change description for all merge requests and delete all stale branches older then a year options/buttons
// @author       Ralbuh
// @include      *gitlab*merge_requests*
// @include      *gitlab*/-/branches/stale*
// ==/UserScript==

function mrUrl(project, mrId, suffix = '') {
    return `/api/v4/projects/${project}/merge_requests/${mrId}${suffix}`;
}

// Extract project path per-link: document.body.dataset.projectId is absent on group-level MR pages
// and wrong for mixed-project lists. The link href always contains the correct project path.
function bulkMRAction(doneMsg, action) {
    processing();
    const fetches = [...document.querySelectorAll('li.merge-request a.issue-title-text')].map(link => {
        const [projectPath, mrId] = link.href.split('/-/merge_requests/');
        const encodedProject = encodeURIComponent(new URL(projectPath).pathname.slice(1));
        return action(encodedProject, mrId);
    });
    Promise.all(fetches).then(() => { alert(doneMsg(fetches.length)); location.reload(); });
}

function mergeAll() {
    if (!confirm("Are you sure you want to merge all listed merge requests?")) return;
    bulkMRAction(n => `Merged ${n} merge requests.`, (project, mrId) => {
        console.log(`Merging MR: [${mrUrl(project, mrId, '/merge')}]`);
        return fetch(mrUrl(project, mrId, '/merge'), {method: 'PUT', headers: {'X-CSRF-TOKEN': csrfToken}})
            .then(res => res.json())
            .then(mr => console.log(`Merged MR ${mrId} - description: [${mr.description}]`));
    });
}

function approveAll() {
    if (!confirm("Are you sure you want to approve all listed merge requests?")) return;
    bulkMRAction(n => `Approved ${n} merge requests.`, (project, mrId) => {
        console.log(`Approving MR: [${mrUrl(project, mrId, '/approve')}]`);
        return fetch(mrUrl(project, mrId, '/approve'), {method: 'POST', headers: {'X-CSRF-TOKEN': csrfToken}})
            .then(res => res.json())
            .then(mr => console.log(`Approved MR ${mrId} - description: [${mr.description}]`));
    });
}

function updateDescription() {
    const description = prompt("Please enter the new description for the merge requests");
    if (description == null) return;
    bulkMRAction(n => `Updated title for ${n} merge requests.`, (project, mrId) => {
        console.log(`Updating MR: [${mrUrl(project, mrId)}]`);
        return fetch(`${mrUrl(project, mrId)}?description=${encodeURIComponent(description)}`, {method: 'PUT', headers: {'X-CSRF-TOKEN': csrfToken}})
            .then(res => res.json())
            .then(mr => console.log(`Updated MR ${mrId} - new description: [${mr.description}]`));
    });
}

async function deleteStaleBranches() {
    const oneYearAgo = new Date(new Date().setFullYear(new Date().getFullYear() - 1));
    const projectApi = `/api/v4/projects/${document.body.dataset.projectId}`;

    processing();

    try {
        // let shownBranches = [...document.querySelectorAll('ul.all-branches li.branch-item a.ref-name')].map(link => {
        //     return link.text.trim()
        // });
        // console.log('shown branches: ' + shownBranches);

        const branches = await fetch(`${projectApi}/repository/branches?state=stale&per_page=100&page=1`).then(r => r.json());
        const staleBranches = branches.filter(b => !b.default && !b.protected && b.commit && new Date(b.commit.committed_date) < oneYearAgo);
        console.log('stale branches: ' + staleBranches.map(sb => sb.name));

        const checks = await Promise.all(staleBranches.map(async b => {
            const encoded = encodeURIComponent(b.name);
            const [merged, closed] = await Promise.all([
                fetch(`${projectApi}/merge_requests?source_branch=${encoded}&state=merged`).then(r => r.json()),
                fetch(`${projectApi}/merge_requests?source_branch=${encoded}&state=closed`).then(r => r.json()),
            ]);
            return { branch: b, hasClosedMR: merged.length > 0 || closed.length > 0 };
        }));

        const toDelete = checks.filter(c => c.hasClosedMR).map(c => c.branch);
        console.log('to delete branches: ' + toDelete.map(b => b.name));

        document.body.style.removeProperty("opacity");
        document.body.style.removeProperty("cursor");

        if (!toDelete.length) {
            alert("No stale branches with merged/closed MRs found.");
            return;
        }

        const branchList = toDelete.map(b => `- ${b.name} (${b.commit.committed_date.slice(0, 10)})`).join('\n');

        if (!confirm(`Delete ${toDelete.length} stale branches?\n\n${branchList}`)) return;
        processing();

        await Promise.all(toDelete.map(b => {
            console.log(`Deleting branch: ${b.name}`);
            return fetch(`${projectApi}/repository/branches/${encodeURIComponent(b.name)}`, {
                method: 'DELETE',
                headers: { 'X-CSRF-TOKEN': csrfToken }
            });
        }));

        alert(`Deleted ${toDelete.length} stale branches.`);
        location.reload();
    } catch (e) {
        done();
        alert(`Error: ${e.message}`);
    }
}

function processing() { 
    document.body.style.opacity = "0.2";
    document.body.style.cursor = 'progress';
}

// function done() { document.body.style.removeProperty("opacity") }

const csrfToken = document.querySelector('meta[name="csrf-token"]').content;

(async () => {
    'use strict';

    const mergeAllButton = `
        <span class="gl-ml-3">
            <button type="button" class="btn gl-button btn-md btn-confirm merge-all-btn"><span class="gl-button-text">Merge All</span></button>
        </span>
    `;
    const approveAllButton = `
        <span class="gl-ml-3">
            <button type="button" class="btn gl-button btn-md btn-confirm approve-all-btn"><span class="gl-button-text">Approve All</span></button>
        </span>
    `;
    const updateAllButton = `
        <span class="gl-ml-3">
            <button type="button" class="btn gl-button btn-md btn-confirm update-all-btn"><span class="gl-button-text">Update description for all</span></button>
        </span>
    `;

    if (window.location.pathname.includes('/-/branches/stale')) {
        const deleteStaleBranchesButton = `
            <span class="gl-ml-3">
                <button type="button" class="btn gl-button btn-md btn-danger delete-stale-branches-btn"><span class="gl-button-text">Delete stale branches</span></button>
            </span>
        `;

        document.querySelector('.gl-search-box-by-click').insertAdjacentHTML("afterend", deleteStaleBranchesButton);
        document.querySelector('.delete-stale-branches-btn').onclick = deleteStaleBranches;
        return;
    }

    document.querySelector('.sort-dropdown-container').insertAdjacentHTML("afterend", mergeAllButton);
    document.querySelector('.sort-dropdown-container').insertAdjacentHTML("afterend", approveAllButton);
    document.querySelector('.sort-dropdown-container').insertAdjacentHTML("afterend", updateAllButton);
    document.querySelector('.merge-all-btn').onclick = mergeAll;
    document.querySelector('.approve-all-btn').onclick = approveAll;
    document.querySelector('.update-all-btn').onclick = updateDescription;
})();
