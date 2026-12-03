let generationRetryBusy = false;
let generationRetryOperation = null;
// Keep uncertain submissions separate by their immutable source identity.
// Returning to a space after a lost response must reuse its pending key.
const generationRetryKeys = new Map();

function invalidateGenerationRetryContext() {
  generationRetryOperation = null;
  generationRetryBusy = false;
}

async function retryFailedGeneration(job) {
  if (generationRetryBusy || generationBusy) return;
  const context = globalThis.docomatorCaptureSpaceContext();
  if (!job?.id || job.spaceId !== context.spaceId || !context.isCurrent()) return;
  const holder = document.querySelector("#documentGenerationStatus");
  if (!holder) return;
  const sourceKey = `${context.spaceId}\u0000${job.id}`;
  const idempotencyKey = generationRetryKeys.get(sourceKey) || newGenerationKey();
  generationRetryKeys.set(sourceKey, idempotencyKey);
  const operation = { context, sourceKey, idempotencyKey };
  generationRetryOperation = operation;
  const current = () => generationRetryOperation === operation && context.isCurrent();
  generationRetryBusy = true;
  let confirmedJobId = null;
  holder.insertAdjacentHTML(
    "afterbegin",
    `<div class="generation-state is-pending" id="generationRetryProgress" role="status"><span aria-hidden="true">⏳</span><div><strong>Создаём повторное задание</strong><p>В новый выпуск войдут только проблемные участники. Готовые файлы исходного задания не изменяются.</p></div></div>`
  );
  try {
    const body = await generationFetchJson(
      context.endpoint(`/document-jobs/${encodeURIComponent(job.id)}/retry-failed`),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idempotencyKey })
      }
    );
    if (!current()) return;
    const repeated = body.data.job;
    confirmedJobId = repeated.id;
    generationRetryKeys.delete(sourceKey);
    holder.innerHTML = `<div class="generation-state is-pending"><span aria-hidden="true">⏳</span><div><strong>Повторное задание создано</strong><p>Проблемных результатов: ${body.data.retriedUnitCount}. Отслеживаем новое задание отдельно от исходного.</p></div></div>`;
    generationAutoOpenJobId = repeated.id;
    await pollGenerationJob(repeated.id);
  } catch (error) {
    if (!current()) return;
    holder.querySelector("#generationRetryProgress")?.remove();
    if (confirmedJobId !== null) {
      holder.insertAdjacentHTML("afterbegin", '<div class="generation-state is-warning"><div><strong>Повторное задание сохранено</strong><p>Не удалось обновить состояние. Откройте историю выпусков, чтобы продолжить просмотр.</p></div></div>');
      return;
    }
    holder.insertAdjacentHTML(
      "afterbegin",
      `<div class="generation-state is-error"><span aria-hidden="true">⛔</span><div><strong>Повторный запуск не подтверждён</strong><p>${generationEscape(error?.message || "Повторите действие.")}</p><p>Готовые файлы сохранены. Повторите действие: уже созданное задание будет найдено без дублирования.</p>${error?.operationId ? `<small>Идентификатор операции: <code>${generationEscape(error.operationId)}</code>.</small>` : ""}</div></div>`
    );
  } finally {
    if (generationRetryOperation === operation) {
      generationRetryOperation = null;
      generationRetryBusy = false;
    }
  }
}

const baseRenderGenerationJobWithRetry = renderGenerationJob;
renderGenerationJob = function renderGenerationJobWithRetry(payload) {
  baseRenderGenerationJobWithRetry(payload);
  const job = payload?.job;
  const holder = document.querySelector("#documentGenerationStatus");
  if (
    !job ||
    job.spaceId !== currentGenerationSpaceId() ||
    !holder ||
    job.failedCount < 1 ||
    !["partial", "failed"].includes(job.state)
  ) {
    return;
  }
  const actions = document.createElement("div");
  actions.className = "generation-state is-warning";
  actions.innerHTML = `
    <span aria-hidden="true">↻</span>
    <div>
      <strong>Можно повторить только проблемные результаты</strong>
      <p>Будет создано новое задание для ${job.failedCount} неуспешных строк. Уже готовые документы исходного выпуска останутся без изменений.</p>
      <div class="generation-downloads"><button class="primary-button" id="generationRetryFailed" type="button">Повторить ошибки (${job.failedCount})</button></div>
    </div>`;
  holder.append(actions);
  actions
    .querySelector("#generationRetryFailed")
    ?.addEventListener("click", () => retryFailedGeneration(job));
};
