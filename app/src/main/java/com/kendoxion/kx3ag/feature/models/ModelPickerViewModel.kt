package com.kendoxion.kx3ag.feature.models

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.kendoxion.kx3ag.data.models.ModelCatalog
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.ModelSelection
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.data.settings.SettingsRepository
import com.kendoxion.kx3ag.llm.ProviderException
import com.kendoxion.kx3ag.llm.models.ModelFamily
import com.kendoxion.kx3ag.llm.models.ModelHeuristics
import com.kendoxion.kx3ag.llm.models.ModelInfo
import com.kendoxion.kx3ag.llm.models.ModelTraits
import com.kendoxion.kx3ag.llm.models.ModelVendor
import com.kendoxion.kx3ag.ui.text.UiText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class CapabilityFilter { REASONING, VISION, CONTEXT_1M, IMAGES }

data class ModelRow(
    val info: ModelInfo,
    val family: ModelFamily?,
    val traits: ModelTraits,
    val providerId: String = "",
    val providerName: String = "",
) {
    val effectiveContextLength: Int?
        get() = info.contextLength ?: ModelHeuristics.canonicalContextLength(info.id)
}

data class ModelPickerState(
    val providers: List<ProviderProfile> = emptyList(),
    val providerId: String? = null,
    val allProvidersSelected: Boolean = false,
    val rows: List<ModelRow> = emptyList(),
    val vendors: List<ModelVendor> = emptyList(),
    val totalCount: Int = 0,
    val remembered: ModelSelection? = null,
    val isRefreshing: Boolean = false,
    val error: UiText? = null,
)

internal object ModelRowFilter {
    const val ONE_MILLION_CONTEXT = 1_000_000

    fun apply(
        rows: List<ModelRow>,
        text: String,
        capabilities: Set<CapabilityFilter>,
        vendor: ModelVendor?,
    ): List<ModelRow> = rows.filter { row ->
        (vendor == null || row.family?.vendor == vendor) &&
            capabilities.all { matchesCapability(row, it) } &&
            (text.isEmpty() || matchesText(row, text))
    }

    fun matchesCapability(row: ModelRow, filter: CapabilityFilter): Boolean = when (filter) {
        CapabilityFilter.VISION -> row.traits.vision
        CapabilityFilter.REASONING -> row.traits.reasoning
        CapabilityFilter.CONTEXT_1M -> (row.effectiveContextLength ?: 0) >= ONE_MILLION_CONTEXT
        CapabilityFilter.IMAGES -> row.traits.generatesImages
    }

    private fun matchesText(row: ModelRow, text: String): Boolean {
        val words = text.split(' ').filter { it.isNotBlank() }
        val haystack = listOfNotNull(
            row.info.id,
            row.info.name,
            row.family?.displayName,
            row.family?.vendor?.displayName,
            row.providerName.takeIf { it.isNotBlank() },
        ).joinToString(" ")
        return words.all { haystack.contains(it, ignoreCase = true) }
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class ModelPickerViewModel(
    initialProviderId: String?,
    private val settings: SettingsRepository,
    private val catalog: ModelCatalog,
) : ViewModel() {
    private val providerSelection = MutableStateFlow(initialProviderId)
    private val query = MutableStateFlow("")
    private val capabilities = MutableStateFlow(emptySet<CapabilityFilter>())
    private val vendor = MutableStateFlow<ModelVendor?>(null)
    private val refreshing = MutableStateFlow(false)
    private val error = MutableStateFlow<UiText?>(null)

    val queryText: StateFlow<String> = query.asStateFlow()
    val activeCapabilities: StateFlow<Set<CapabilityFilter>> = capabilities.asStateFlow()
    val activeVendor: StateFlow<ModelVendor?> = vendor.asStateFlow()

    val agents: StateFlow<List<AgentProfile>> = settings.settings
        .map { it.agents.agents }
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), emptyList())

    val showsAgents: StateFlow<Boolean> = settings.settings
        .map { it.mode.multipleAgents }
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), true)

    private val providers = settings.settings.map { it.providers }

    private val targetProviders = combine(providers, providerSelection) { list, chosen ->
        when {
            list.isEmpty() -> TargetProviders(emptyList(), activeProvider = null, allSelected = false)
            chosen == ALL_PROVIDERS_SENTINEL && list.size > 1 -> TargetProviders(list, activeProvider = null, allSelected = true)
            else -> {
                val active = list.firstOrNull { it.id == chosen } ?: list.first()
                TargetProviders(listOf(active), activeProvider = active, allSelected = false)
            }
        }
    }

    private val allRows = targetProviders.flatMapLatest { target ->
        if (target.selected.isEmpty()) {
            flowOf(emptyList())
        } else if (target.selected.size == 1) {
            val profile = target.selected.first()
            catalog.observe(profile.id).map { cached ->
                cached?.models.orEmpty().map {
                    ModelRow(it, it.family, it.traits, providerId = profile.id, providerName = profile.name)
                }
            }
        } else {
            combine(
                target.selected.map { profile ->
                    catalog.observe(profile.id).map { cached ->
                        cached?.models.orEmpty().map {
                            ModelRow(it, it.family, it.traits, providerId = profile.id, providerName = profile.name)
                        }
                    }
                },
            ) { perProvider ->
                perProvider.asList().flatten()
            }
        }
    }.flowOn(Dispatchers.Default)

    private val filters = combine(query, capabilities, vendor) { text, caps, chosenVendor ->
        Filters(text.trim(), caps, chosenVendor)
    }

    private val listing = combine(allRows, filters) { rows, active ->
        rows to ModelRowFilter.apply(rows, active.text, active.capabilities, active.vendor)
    }.flowOn(Dispatchers.Default)

    private val status = combine(refreshing, error) { isRefreshing, failure -> isRefreshing to failure }

    private val remembered = settings.settings.map { it.rememberedModels }.distinctUntilChanged()

    val state: StateFlow<ModelPickerState> = combine(providers, targetProviders, listing, status, remembered) { list, target, (rows, filtered), (isRefreshing, failure), lastModels ->
        val current = target.activeProvider
        ModelPickerState(
            providers = list,
            providerId = current?.id,
            allProvidersSelected = target.allSelected,
            rows = filtered,
            vendors = rows.mapNotNull { it.family?.vendor }.groupingBy { it }.eachCount().entries.sortedByDescending { it.value }.map { it.key },
            totalCount = rows.size,
            remembered = current?.let { lastModels[it.id]?.selectionIn(it.id) },
            isRefreshing = isRefreshing,
            error = failure,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), ModelPickerState())

    init {
        viewModelScope.launch {
            targetProviders.map { target -> target.selected.map { it.id } }.distinctUntilChanged().collect { ids ->
                val currentSettings = settings.current()
                ids.forEach { id ->
                    currentSettings.provider(id)?.let { catalog.refreshIfStale(it) }
                }
            }
        }
    }

    fun selectProvider(id: String) {
        providerSelection.value = id
        vendor.value = null
    }

    fun selectAllProviders() {
        providerSelection.value = ALL_PROVIDERS_SENTINEL
        vendor.value = null
    }

    fun search(text: String) {
        query.value = text
    }

    fun toggle(filter: CapabilityFilter) = capabilities.update { if (filter in it) it - filter else it + filter }

    fun toggle(selected: ModelVendor) = vendor.update { if (it == selected) null else selected }

    fun clearVendor() {
        vendor.value = null
    }

    fun clearFilters() {
        capabilities.value = emptySet()
        vendor.value = null
        query.value = ""
    }

    fun refresh() {
        val currentState = state.value
        val targetIds = if (currentState.allProvidersSelected) {
            currentState.providers.map { it.id }
        } else {
            listOfNotNull(currentState.providerId)
        }
        if (targetIds.isEmpty()) return
        viewModelScope.launch {
            refreshing.value = true
            error.value = null
            var lastError: UiText? = null
            try {
                val currentSettings = settings.current()
                targetIds.forEach { id ->
                    val profile = currentSettings.provider(id) ?: return@forEach
                    try {
                        catalog.refresh(profile)
                    } catch (e: ProviderException) {
                        lastError = e.message?.let(UiText::Raw)
                    }
                }
                error.value = lastError
            } finally {
                refreshing.value = false
            }
        }
    }

    fun traitsOf(selection: ModelSelection): ModelTraits = catalog.info(selection.providerId, selection.modelId).traits

    fun selection(row: ModelRow, current: ModelSelection?): ModelSelection {
        val providerKey = row.providerId.ifEmpty { state.value.providerId ?: current?.providerId.orEmpty() }
        val keptEffort = current?.reasoningEffort?.takeIf { it in row.traits.reasoningEfforts }
        return ModelSelection(providerKey, row.info.id, keptEffort)
    }

    private data class TargetProviders(
        val selected: List<ProviderProfile>,
        val activeProvider: ProviderProfile?,
        val allSelected: Boolean,
    )

    private data class Filters(
        val text: String,
        val capabilities: Set<CapabilityFilter>,
        val vendor: ModelVendor?,
    )

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
        const val ALL_PROVIDERS_SENTINEL = "__all_providers__"
    }
}
