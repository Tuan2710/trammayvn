import { fetchSpots } from './api/client';
import { SkyView } from './sky/skyView';
import { state } from './state/store';
import {
  closeWeatherDashboard,
  filterWeatherRegion,
  loadAllSpotsWeather,
  openWeatherDashboard,
  renderAllSpotsWeatherBoard,
  selectSpotFromBoard,
  switchBoardDay
} from './ui/dashboard';
import { copyTrekBrief, exportTrekCardImage } from './ui/exportCard';
import { dismissIntroOverlay, runIntroSequence } from './ui/intro';
import {
  closeDrawer,
  closePopup,
  deleteSavedSpot,
  jumpPresetSpot,
  locateUser,
  navAction,
  openMainPopup,
  openSavedSpot,
  registerDashboardOpener,
  retryLiveFetch,
  saveCurrentSpot,
  selectLocation,
  toggle7Days,
  toggleMinimizePopup,
  updateSavedBadge,
  switchPopupView
} from './ui/locationAndNav';
import {
  cycleSatelliteOverlay,
  initMap,
  renderDefaultSpotMarkers,
  setGoogleMapLayer
} from './ui/map';
import {
  closeDetailModal,
  handleSmoothHourSlide,
  jumpToAstroNextDay,
  openDetailModal,
  selectHourlyPoint,
  setModalDay,
  switchModalTab
} from './ui/modal';
import {
  executeGlobalSearch,
  handleSearchInput,
  jumpToGeoItem,
  jumpToSearchedPoint,
  toggleSearch
} from './ui/search';

registerDashboardOpener(openWeatherDashboard);

Object.assign(window, {
  dismissIntroOverlay,
  setGoogleMapLayer,
  toggleSearch,
  handleSearchInput,
  executeGlobalSearch,
  jumpPresetSpot,
  openWeatherDashboard,
  filterWeatherRegion,
  openDetailModal,
  openMainPopup,
  cycleSatelliteOverlay,
  locateUser,
  retryLiveFetch,
  toggleMinimizePopup,
  saveCurrentSpot,
  closePopup,
  switchPopupView,
  toggle7Days,
  copyTrekBrief,
  exportTrekCardImage,
  closeDetailModal,
  switchModalTab,
  closeDrawer,
  loadAllSpotsWeather,
  closeWeatherDashboard,
  switchBoardDay,
  renderAllSpotsWeatherBoard,
  navAction,
  selectHourlyPoint,
  handleSmoothHourSlide,
  setModalDay,
  jumpToAstroNextDay,
  selectSpotFromBoard,
  jumpToSearchedPoint,
  jumpToGeoItem,
  selectLocation,
  openSavedSpot,
  deleteSavedSpot,
  renderDefaultSpotMarkers,
  SkyView
});

runIntroSequence();
initMap();

document.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    if (SkyView.isOpen()) {
      navAction('map');
      return;
    }
    if (!document.getElementById('detail-modal')?.classList.contains('hidden')) {
      closeDetailModal();
      return;
    }
    if (!document.getElementById('weather-dashboard-modal')?.classList.contains('hidden')) {
      closeWeatherDashboard();
      return;
    }
    if (!document.getElementById('drawer-modal')?.classList.contains('hidden')) {
      closeDrawer();
      return;
    }
    if (!document.getElementById('search-bar')?.classList.contains('hidden')) {
      toggleSearch();
      return;
    }
  }
  if (e.key === '/' && (document.activeElement as HTMLElement | null)?.tagName !== 'INPUT') {
    e.preventDefault();
    if (document.getElementById('search-bar')?.classList.contains('hidden')) toggleSearch();
  }
});

void fetchSpots()
  .then(spots => {
    if (spots.length > 0) {
      state.spots = spots;
      renderDefaultSpotMarkers();
    }
  })
  .catch(() => {
    // keep default seed spot if spots endpoint unavailable
  });

window.addEventListener('load', () => {
  try {
    Object.keys(localStorage).forEach(k => {
      if (k.startsWith('sr_spot_v210_') || k.startsWith('sr_scan_v210_') || k.startsWith('sr_all_spots_v210_')) {
        localStorage.removeItem(k);
      }
    });
  } catch {
    // ignore storage errors
  }
  setTimeout(() => {
    updateSavedBadge();
    if (state.map) state.map.invalidateSize();
    void selectLocation(
      state.currentSpot.lat,
      state.currentSpot.lon,
      state.currentSpot.name,
      state.currentSpot.bortle,
      state.currentSpot.elevation
    );
  }, 150);
});
