// GenreLibrary.vue
<template>
  <div class="main-content">
    <div class="d-flex align-items-center justify-content-between mt-3">
      <div class="d-inline-flex align-items-center">
        <Icon icon="genres" class="title-color me-2" />
        <span class="main-title">
          Genres
        </span>
      </div>
      <ul class="nav adapt-text header-actions">
        <li>
          <router-link v-longpress-tooltip :to="sizeRoute" title="Most albums">
            <Icon icon="albums" />
          </router-link>
        </li>
        <li>
          <router-link v-longpress-tooltip :to="azRoute" title="A-Z">
            <Icon icon="sort-alpha" />
          </router-link>
        </li>
        <li>
          <router-link v-longpress-tooltip :to="cloudRoute" title="Cloud view">
            <Icon icon="cloud" />
          </router-link>
        </li>
      </ul>
    </div>
    <div v-if="sortedItems.length > 0">
      <!-- CLOUD MODE -->
      <GenreCloud
        v-if="sort === 'cloud'"
        :items="sortedItems"
      />

      <!-- NORMAL MODE -->
      <template v-else>
        <div
          v-for="item in sortedItems"
          :key="item.id"
          class="section-wrapper"
        >
          <div class="d-flex align-items-center justify-content-between">
            <router-link
              :to="{ name: 'genre', params: { id: item.id } }"
              class="d-inline-flex align-items-center"
            >
              <span class="section-title">
                {{ item.name }} - {{ item.albumCount }}
              </span>

              <Icon icon="albums" class="title-color xsmall ms-1" />
            </router-link>

            <b-button
              v-longpress-tooltip
              variant="transparent"
              class="me-2"
              title="Genre Radio"
              @click="radio.shuffleGenre(item.id)"
            >
              <Icon icon="radio" />
            </b-button>
          </div>

          <ArtistList
            :items="item.artists"
            :allow-h-scroll="true"
          />
        </div>
      </template>
    </div>
    <InfiniteLoader
      v-if="sort !== 'cloud' && hasMore"
      :loading="loadingMore"
      :has-more="hasMore"
      @load-more="loadMoreGenres"
    />
  </div>
</template>

<script>
  import { defineComponent, ref, computed, watch, inject } from 'vue'
  import { orderBy } from 'lodash-es'
  import ArtistList from '@/library/artist/ArtistList.vue'
  import GenreCloud from './GenreCloud.vue'
  import { useRadioStore } from '@/player/radio'
  import { useRoute } from 'vue-router'

  export default defineComponent({
    components: {
      ArtistList: ArtistList,
      GenreCloud: GenreCloud,
    },

    setup: function () {
      var api = inject('$api')
      var radio = useRadioStore()
      var route = useRoute()

      /** Genres with their first artists (empty in cloud mode). */
      var items = ref([])
      var allGenres = ref([])
      var nextGenreIndex = ref(0)
      var loading = ref(true)
      var loadingMore = ref(false)
      var hasMore = ref(false)
      var sort = ref(route.params.sort || null)
      var GENRE_BATCH_SIZE = 4
      var GENRE_CONCURRENCY = 2
      var loadGeneration = 0

      var sortedItems = computed(function () {
        if (!items.value.length) {
          return []
        }

        if (sort.value === 'a-z') {
          return orderBy(items.value, 'name')
        }

        return orderBy(items.value, 'albumCount', 'desc')
      })

      // Route objects used by the sort links in the header.
      var sizeRoute = computed(function () {
        return Object.assign({}, route, { params: { sort: 'size' } })
      })

      var azRoute = computed(function () {
        return Object.assign({}, route, { params: { sort: 'a-z' } })
      })

      var cloudRoute = computed(function () {
        return Object.assign({}, route, { params: { sort: 'cloud' } })
      })

      /**
       * Build a genre entry together with its first artists.
       *
       * @param {Object} genre
       * @returns {Promise<Object>}
       */
      async function createGenreWithArtists(genre) {
        var artists = await api.getArtistsByGenre(genre.id, 16, 0)

        return {
          id: genre.id,
          name: genre.name,
          albumCount: genre.albumCount,
          artists: artists,
        }
      }

      /**
       * Load the next batch of genres with bounded concurrency (max 2 requests
       * at a time), triggered on demand by InfiniteLoader.
       *
       * @returns {Promise<void>}
       */
      async function loadMoreGenres() {
        if (loadingMore.value || !hasMore.value || sort.value === 'cloud') {
          return
        }

        var generation = loadGeneration
        var orderedGenres = sort.value === 'a-z'
          ? orderBy(allGenres.value, 'name')
          : orderBy(allGenres.value, 'albumCount', 'desc')

        var batch = orderedGenres.slice(
          nextGenreIndex.value,
          nextGenreIndex.value + GENRE_BATCH_SIZE
        )

        if (!batch.length) {
          hasMore.value = false
          return
        }

        loadingMore.value = true

        try {
          var queue = batch.slice()
          var loaded = []

          var worker = async function () {
            while (queue.length > 0) {
              if (generation !== loadGeneration) {
                return
              }

              var genre = queue.shift()
              var entry = await createGenreWithArtists(genre)
              loaded.push(entry)
            }
          }

          var workers = []

          for (var w = 0; w < GENRE_CONCURRENCY; w++) {
            workers.push(worker())
          }

          await Promise.all(workers)

          if (generation !== loadGeneration) {
            return
          }

          for (var i = 0; i < loaded.length; i++) {
            items.value.push(loaded[i])
          }

          nextGenreIndex.value += batch.length
          hasMore.value = nextGenreIndex.value < orderedGenres.length
        } catch (error) {
          console.error('Failed to load genre batch:', error)
        } finally {
          if (generation === loadGeneration) {
            loadingMore.value = false
          }
        }
      }

      async function loadGenres() {
        loadGeneration += 1
        loading.value = true
        loadingMore.value = false
        items.value = []
        allGenres.value = []
        nextGenreIndex.value = 0
        hasMore.value = false

        try {
          var genres = await api.getGenres()
          allGenres.value = genres

          // CLOUD MODE = metadata only
          if (sort.value === 'cloud') {
            var cloudItems = []

            for (var i = 0; i < genres.length; i++) {
              cloudItems.push({
                id: genres[i].id,
                name: genres[i].name,
                albumCount: genres[i].albumCount,
                artists: [],
              })
            }

            items.value = cloudItems
            return
          }

          hasMore.value = genres.length > 0
          await loadMoreGenres()
        } catch (error) {
          console.error('Failed to load genres or artists:', error)
        } finally {
          loading.value = false
        }
      }

      watch(
        function () {
          return route.params.sort
        },
        async function (newSort) {
          sort.value = newSort || null
          await loadGenres()
        },
        { immediate: true }
      )

      return {
        items: items,
        sortedItems: sortedItems,
        loading: loading,
        loadingMore: loadingMore,
        hasMore: hasMore,
        sort: sort,
        sizeRoute: sizeRoute,
        azRoute: azRoute,
        cloudRoute: cloudRoute,
        loadGenres: loadGenres,
        loadMoreGenres: loadMoreGenres,
        radio: radio,
        api: api,
      }
    },
  })
</script>
