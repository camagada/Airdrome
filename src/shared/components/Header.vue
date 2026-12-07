// Header.vue
<template>
  <div
    class="header-container"
    :class="{
      'header-container--hero': variant === 'hero',
      'header-container--no-image': !image
    }"
  >
    <div
      class="header-backdrop"
      :style="{
        '--backgroundImage': backgroundImage,
        '--blurAmount': variant === 'hero' ? '0px' : blur
      }"
    />
    <div class="header">
      <img
        v-if="variant !== 'hero'"
        :src="image || fallbackImage"
        :title="hover"
        class="cover-image cursor-pointer"
        @click="$emit('click')"
      >
      <div class="header-content">
        <slot />
      </div>
    </div>
  </div>
</template>

<script>
  import { defineComponent, computed } from 'vue'
  import fallbackImage from '@/shared/assets/fallback.svg'

  export default defineComponent({
    props: {
      /** Cover image URL; falls back to the default artwork when empty. */
      image: { type: String, default: null },
      /** CSS blur amount applied to the backdrop. */
      blur: { type: String, default: '5px' },
      /** Tooltip shown on the cover image. */
      hover: { type: String, default: null },
      /** Layout variant ('default' or 'hero'). */
      variant: { type: String, default: 'default' },
    },
    emits: ['click'],
    setup: function (props) {
      var backgroundImage = computed(function () {
        var image = props.image

        if (!image) {
          if (props.variant === 'hero') {
            return 'none'
          }

          image = fallbackImage
        }

        return "url('" + image + "')"
      })

      return {
        fallbackImage: fallbackImage,
        backgroundImage: backgroundImage
      }
    }
  })
</script>

<style scoped>
  .header-container {
    position: relative;
    display: flex;
    flex-direction: row;
    align-items: stretch;   /* was: center — let .header fill full height */
    height: 170px;
  }

  .header {
    position: relative;
    display: flex;
    flex-direction: row;
    align-items: center;    /* now centers within the full 190px */
    padding-left: -0.5rem;
    width: 100%;
    height: 100%;           /* fill the stretched container */
    box-sizing: border-box;
  }

  .cover-image {
    width: 140px;
    height: 140px;
    object-fit: cover;
    border-radius: var(--theme-radius-sm);
    flex-shrink: 0;
  }

  .header-backdrop {
    position: absolute;
    top: -15px;
    left: -15px;
    width: calc(100% + 20px);
    height: calc(100% + 20px);
    z-index: -1;
    opacity: 0.92;
    filter: blur(var(--blurAmount));
    background-image: linear-gradient(to bottom, transparent, black), var(--backgroundImage);
    background-size: cover;
    background-position: center;
  }

  .header-content {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding-left: 1rem;
  }

  /* Hero mode (e.g. ArtistDetails) */
  .header-container--hero {
    height: 340px;
    overflow: hidden;
  }

  .header-container--hero .header {
    align-items: flex-end;
    padding-bottom: 1.25rem;
  }

  .header-container--hero .header-content {
    padding-left: 1.25rem;
    padding-right: 1.25rem;
  }

  .header-container--hero .header-backdrop {
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    opacity: 1;
    filter: none;
    background-image:
      linear-gradient(
        to bottom,
        rgba(0, 0, 0, 0.12) 0%,
        rgba(0, 0, 0, 0.45) 55%,
        var(--theme-background, var(--theme-elevation-1)) 100%
      ),
      var(--backgroundImage);
    background-size: cover;
    background-position: center 25%;
  }

  .header-container--hero.header-container--no-image .header-backdrop {
    background-image: linear-gradient(
      to bottom,
      var(--theme-elevation-2, var(--theme-elevation-1)) 0%,
      var(--theme-background, var(--theme-elevation-1)) 100%
    );
  }

  @media (max-width: 768px) {
    .header-container--hero {
      height: 250px;
    }

    .header-container--hero .header {
      padding-bottom: 1rem;
    }

    .header-container--hero .header-content {
      padding-left: 1rem;
      padding-right: 1rem;
    }
  }
</style>
