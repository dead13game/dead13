<template>
  <div class="solo-shell">
    <!-- ═══ 入口：子模式选择 ═══ -->
    <section v-if="entryStage === 'mode'" class="solo-entry">
      <h2 class="entry-title">单机模式</h2>
      <p class="entry-sub">技能卡肉鸽 · 章节爬塔</p>
      <div class="entry-modes">
        <button class="mode-card mode-card--pure" @click="solo.showCharacterSelect()">
          <span class="mode-card__name">🧭 纯净模式</span>
          <span class="mode-card__desc">三章爬塔 · 抽卡构筑</span>
        </button>
        <button class="mode-card mode-card--story" disabled>
          <span class="mode-card__name">📖 剧情模式</span>
          <span class="mode-card__desc">敬请期待</span>
        </button>
      </div>
      <div class="entry-actions">
        <button
          v-if="entryHasSave"
          class="solo-btn solo-btn--primary"
          @click="continueSave"
        >
          📂 继续上次
        </button>
        <button class="solo-btn solo-btn--ghost" @click="goMenu">🏠 返回主菜单</button>
      </div>
      <p v-if="entryMsg" class="entry-msg">{{ entryMsg }}</p>
    </section>

    <!-- ═══ 入口：角色选择 ═══ -->
    <section v-else-if="entryStage === 'chars'" class="solo-char-select">
      <h2 class="entry-title">选择角色</h2>
      <p class="entry-sub">每名角色有独立初始卡组与战斗机制</p>
      <div class="char-grid">
        <article v-for="id in SOLO_CHAR_IDS" :key="id" class="char-card">
          <h3 class="char-name">
            {{ characterName(id) }}<span class="char-title">{{ characterTitle(id) }}</span>
          </h3>
          <p class="char-school">本命流派：{{ charMeta(id).school }}</p>
          <p class="char-blurb">{{ charMeta(id).blurb }}</p>
          <div class="char-deck">
            <b>初始卡组</b>
            <span v-for="entry in charDeck(id)" :key="entry.cardId" class="deck-chip">
              {{ cardName(entry.cardId) }}×{{ entry.count }}
            </span>
          </div>
          <button class="solo-btn solo-btn--primary" @click="startRun(id)">开始</button>
        </article>
      </div>
      <div class="entry-actions">
        <button class="solo-btn solo-btn--ghost" @click="solo.backToEntry()">↩ 返回</button>
      </div>
    </section>

    <template v-else>
    <!-- 顶部玩家状态栏 -->
    <div class="solo-hud">
      <div class="hud-left">
        <span class="hud-name">⚔️ {{ characterName(player.charId) }}</span>
        <span class="hud-hp">
          HP {{ player.hp }}/{{ player.maxHp }}
          <b v-if="combat?.playerShield">🛡{{ combat.playerShield }}</b>
          <span
            v-if="hpFlash"
            :key="hpFlash.key"
            class="hp-flash"
            :class="hpFlash.type === 'heal' ? 'hp-flash--heal' : ''"
          >{{ hpFlash.type === "heal" ? "+" : "-" }}{{ hpFlash.dmg }}</span>
        </span>
        <span
          class="hud-gold"
          :class="{ 'gold--active': goldClicks > 0 }"
          @click="onGoldClick"
          title="连点 3 下打开开发日志"
        >
          💰 {{ player.gold }}<b v-if="goldClicks > 0" class="gold-progress">{{ goldClicks }}/3</b>
        </span>
      </div>
      <div class="hud-right">
        <span class="hud-chapter">
          第 {{ soloState.chapter }} / 3 章 · {{ chapterTitle }}
        </span>
        <span class="hud-lv">Lv.{{ player.level }}</span>
        <span class="hud-attrs">
          力{{ player.attrs.str }} 法{{ player.attrs.mag }} 防{{ player.attrs.def }}
        </span>
        <span class="hud-node">第 {{ soloState.nodeIndex + 1 }}/{{ soloState.mapNodes.length }} 节点</span>
        <button class="solo-btn solo-btn--small hud-save" @click="saveAndQuit">
          💾 保存并退出
        </button>
      </div>
    </div>

    <!-- 换章提示（1.5s 淡出） -->
    <div v-if="chapterFlash" :key="chapterFlash.key" class="chapter-flash">
      {{ chapterFlash.text }}
    </div>

    <!-- 属性点分配 -->
    <div v-if="player.pendingAttrPoints > 0" class="attr-panel">
      升级！剩余属性点 {{ player.pendingAttrPoints }}
      <button @click="solo.doApplyAttr('str')">力量+1</button>
      <button @click="solo.doApplyAttr('mag')">法力+1</button>
      <button @click="solo.doApplyAttr('def')">防御+1</button>
    </div>

    <!-- ═══ 地图 ═══ -->
    <section v-if="uiMode === 'map'" class="solo-map">
      <h2 class="chapter-title">{{ soloState.chapterTitle }}</h2>
      <div class="node-chain">
        <div
          v-for="(n, i) in soloState.mapNodes"
          :key="i"
          class="node-item"
          :class="{
            'node--current': i === soloState.nodeIndex,
            'node--done': i < soloState.nodeIndex,
          }"
        >
          <span class="node-icon">{{ nodeIcon(n) }}</span>
          <span class="node-name">{{ nodeName(n) }}</span>
          <span v-if="i < soloState.nodeIndex" class="node-check">✓</span>
        </div>
      </div>
      <button class="solo-btn solo-btn--primary" @click="solo.enterNode()">
        ⚔️ 进入下一节点
      </button>
      <div class="deck-preview">
        <b>牌库：</b>
        <span v-for="(cnt, id) in player.deck" :key="id" class="deck-chip">
          {{ cardName(id) }}×{{ cnt }}
        </span>
      </div>
    </section>

    <!-- ═══ 战斗 ═══ -->
    <section v-else-if="uiMode === 'battle'" class="solo-battle">
      <!-- 角色机制状态条（按当前角色显示，无机制不渲染；点击查看机制说明） -->
      <button
        v-if="mechanicStatus"
        class="char-mechanic"
        :class="{ 'char-mechanic--active': mechanicDetailOpen && mechanicDetail }"
        @click="mechanicDetailOpen = !mechanicDetailOpen"
      >
        🧩 {{ mechanicStatus }}
      </button>
      <div v-if="mechanicDetailOpen && mechanicDetail" class="status-detail">
        <b class="status-detail__label">{{ mechanicDetail.label }}</b>
        <span class="status-detail__text">{{ mechanicDetail.detail }}</span>
        <button class="status-detail__close" @click="mechanicDetailOpen = false">×</button>
      </div>
      <!-- 敌方信息 -->
      <div class="enemy-panel">
        <div class="enemy-avatar">{{ enemyEmoji(combat.enemyKey) }}</div>
        <div class="enemy-name">{{ combat.enemyName }}</div>
        <!-- 敌方状态条（无状态不渲染；点标签展开说明，再点 / × 收起） -->
        <div v-if="enemyStatuses.length" class="status-strip">
          <button
            v-for="chip in enemyStatuses"
            :key="chip.id"
            class="status-chip"
            :class="['status-chip--' + chip.tone, { 'status-chip--active': selectedEnemyStatus === chip.id }]"
            @click="toggleEnemyStatus(chip.id)"
          >
            {{ chip.label }}
          </button>
        </div>
        <div v-if="selectedEnemyChip" class="status-detail">
          <b class="status-detail__label">{{ selectedEnemyChip.label }}</b>
          <span class="status-detail__text">{{ selectedEnemyChip.detail }}</span>
          <button class="status-detail__close" @click="selectedEnemyStatus = null">×</button>
        </div>
        <div class="enemy-hp">
          <div class="hp-bar">
            <div class="hp-fill" :style="{ width: (combat.enemyHp / combat.enemyMaxHp) * 100 + '%' }"></div>
          </div>
          HP {{ combat.enemyHp }}/{{ combat.enemyMaxHp }}
          <span v-if="enemyHpFlash" :key="enemyHpFlash.key" class="enemy-hp-flash">-{{ enemyHpFlash.dmg }}</span>
        </div>
        <!-- 敌方资源面板：行动力/抽牌数/牌堆 -->
        <div class="enemy-stats">
          <span>⚡ 行动力 {{ combat.enemyActionPoints ?? 0 }}</span>
          <span>🃏 抽牌数 {{ combat.enemyDrawCount ?? 0 }}</span>
          <span>🂠 牌堆 {{ combat.enemyPile?.length ?? 0 }}</span>
        </div>
        <!-- 敌方手牌（牌格化，待打出牌放大高亮） -->
        <div class="enemy-hand">
          <span v-if="Object.keys(combat.enemyHand || {}).length === 0" class="enemy-hand-empty">
            敌方手牌为空
          </span>
          <div
            v-for="(cnt, id) in combat.enemyHand"
            :key="id"
            class="enemy-card"
            :class="{ 'enemy-card--pending': combat.enemyPendingPlay?.cardId === id }"
          >
            <div class="card-name">{{ cardName(id) }}</div>
            <div class="card-cost">⚡{{ cardCostLabel(id) }}</div>
            <div class="card-count">×{{ cnt }}</div>
          </div>
        </div>
        <!-- 敌方出牌大预览横幅 -->
        <div v-if="combat.enemyPendingPlay" class="enemy-banner">
          <span class="banner-label">👹 敌方出牌</span>
          <b class="banner-card">{{ cardName(combat.enemyPendingPlay.cardId) }}</b>
          <b class="banner-count">×{{ combat.enemyPendingPlay.count }}</b>
        </div>
        <!-- 敌方行动中提示 -->
        <div
          v-else-if="combat.phase === 'enemy-announce' || combat.phase === 'enemy-resolve'"
          class="enemy-acting"
        >
          👹 敌方行动中…
        </div>
        <div class="round-info">回合 {{ combat.round }}/30</div>
      </div>

      <!-- 玩家状态条（无状态不渲染；点标签展开说明，再点 / × 收起） -->
      <div v-if="playerStatuses.length" class="status-strip">
        <button
          v-for="chip in playerStatuses"
          :key="chip.id"
          class="status-chip"
          :class="['status-chip--' + chip.tone, { 'status-chip--active': selectedPlayerStatus === chip.id }]"
          @click="togglePlayerStatus(chip.id)"
        >
          {{ chip.label }}
        </button>
      </div>
      <div v-if="selectedPlayerChip" class="status-detail">
        <b class="status-detail__label">{{ selectedPlayerChip.label }}</b>
        <span class="status-detail__text">{{ selectedPlayerChip.detail }}</span>
        <button class="status-detail__close" @click="selectedPlayerStatus = null">×</button>
      </div>

      <!-- 抽 3 选 2：扑克选择 -->
      <div v-if="combat.phase === 'pick-poker'" class="poker-pick">
        <p class="pick-hint">
          选 2 张作行动力，剩 1 张为抽牌数（已选 {{ selectedActs.length }}/2）
        </p>
        <div class="poker-row">
          <button
            v-for="(p, i) in combat.pendingPoker"
            :key="i"
            class="poker-card"
            :class="{ 'poker--picked': selectedActs.includes(i) }"
            @click="onPickPoker(i)"
          >
            {{ p.rank }}{{ p.suit }}
          </button>
        </div>
        <!-- 选满 2 张后预览数值 + 确认 -->
        <div v-if="pokerPreview" class="poker-preview">
          <div class="preview-row">
            <span>⚡ 行动力：<b>{{ pokerPreview.actionPoints }}</b></span>
            <span class="preview-detail">
              （{{ pokerPreview.base
              }}<template v-if="pokerPreview.carryBonus > 0">
                + 奇偶 {{ pokerPreview.carryBonus }}</template
              ><template v-if="pokerPreview.hookBonus > 0">
                + 角色 {{ pokerPreview.hookBonus }}</template
              >）
            </span>
          </div>
          <div class="preview-row">
            <span>🃏 抽牌数：<b>{{ pokerPreview.drawCount }}</b></span>
            <span class="preview-detail">（{{ pokerPreview.drawRank }}{{ pokerPreview.drawSuit }}）</span>
          </div>
          <div class="preview-actions">
            <button class="solo-btn solo-btn--primary" @click="confirmPokerPick">
              ✅ 确认
            </button>
            <button class="solo-btn solo-btn--ghost" @click="resetPokerPick">
              重新选择
            </button>
          </div>
        </div>
      </div>

      <!-- 出牌阶段 -->
      <div v-else-if="combat.phase === 'play'" class="play-area">
        <div class="play-info">
          <span class="ap">⚡行动力 {{ combat.actionPoints }}</span>
          <span class="dc">🃏抽牌数 {{ combat.drawCount }}</span>
          <span class="plays">出牌 {{ combat.playsThisTurn }} 次</span>
        </div>

        <div class="hand-area">
          <div
            v-for="(cnt, id) in combat.playerHand"
            :key="id"
            class="hand-card"
            :data-type="SOLO_CARDS[id]?.type || 'utility'"
            :class="{ 'hand--picking': pickingId === id }"
            @click="onPickCard(id)"
          >
            <div class="card-name">{{ cardName(id) }}</div>
            <div class="card-cost">⚡{{ cardCostLabel(id) }}</div>
            <div class="card-count">×{{ cnt }}</div>
          </div>
          <p v-if="Object.keys(combat.playerHand).length === 0" class="empty-hand">手牌为空</p>
        </div>

        <!-- 数量选择器 -->
        <div v-if="pickingId" class="count-picker">
          <span>{{ cardName(pickingId) }} 打出数量：</span>
          <button @click="pickCount = Math.max(1, pickCount - 1)">−</button>
          <b>{{ pickCount }}</b>
          <button @click="pickCount = Math.min(combat.playerHand[pickingId], pickCount + 1)">＋</button>
          <button class="solo-btn solo-btn--small" @click="confirmPlay">打出</button>
          <button class="solo-btn solo-btn--small" @click="viewingCard = pickingId">📖 详情</button>
          <button class="solo-btn solo-btn--ghost" @click="cancelPick">取消</button>
        </div>

        <p v-if="battleMsg" class="battle-msg">{{ battleMsg }}</p>
        <button class="solo-btn solo-btn--end" @click="solo.doEndTurn()">⏭ 结束回合</button>
      </div>

      <!-- 最近打出队列（底部滚动条，敌黄我默认） -->
      <div class="played-queue-wrap">
        <div class="played-queue">
          <template v-for="(item, i) in combat?.playedQueue || []" :key="i">
            <span
              v-if="i > 0 && item.round !== (combat?.playedQueue || [])[i - 1].round"
              class="played-sep"
            ></span>
            <div
              class="played-item"
              :class="{ 'played--enemy': item.side === 'enemy' }"
              @click="selectedPlayed = item"
            >
              {{ cardName(item.cardId) }}×{{ item.count }}
            </div>
          </template>
          <span v-if="!(combat?.playedQueue || []).length" class="played-empty">
            暂无出牌记录
          </span>
        </div>
      </div>
    </section>

    <!-- 出牌详情弹层 -->
    <div v-if="selectedPlayed" class="played-detail" @click="selectedPlayed = null">
      <div class="played-detail__card" @click.stop>
        <h3 class="detail-title" :class="{ 'detail--enemy': selectedPlayed.side === 'enemy' }">
          {{ cardName(selectedPlayed.cardId) }}
        </h3>
        <p class="detail-desc">{{ cardFullDesc(selectedPlayed.cardId) }}</p>
        <p class="detail-meta">
          {{ selectedPlayed.side === "enemy" ? "👹 敌方打出" : "🗡 我方打出" }}
          ×{{ selectedPlayed.count }}
        </p>
        <button class="solo-btn solo-btn--small" @click="selectedPlayed = null">
          关闭
        </button>
      </div>
    </div>

    <!-- 手牌详情弹层（点「详情」查看） -->
    <div v-if="viewingCard" class="played-detail" @click="viewingCard = null">
      <div class="played-detail__card" @click.stop>
        <h3 class="detail-title">{{ cardName(viewingCard) }}</h3>
        <p class="detail-desc">{{ cardFullDesc(viewingCard) }}</p>
        <p class="detail-meta">
          手牌持有 ×{{ combat?.playerHand?.[viewingCard] || 0 }}
        </p>
        <button class="solo-btn solo-btn--small" @click="viewingCard = null">
          关闭
        </button>
      </div>
    </div>

    <!-- ═══ 胜利领卡 ═══ -->
    <section v-else-if="uiMode === 'reward'" class="solo-reward">
      <h2 class="panel-title">🎉 战斗胜利！</h2>
      <p class="reward-info">
        +{{ combat?.lastReward?.gold }} 金币 +{{ combat?.lastReward?.exp }} 经验
        <span v-if="combat?.lastReward?.attrPoint">+{{ combat.lastReward.attrPoint }} 属性点</span>
      </p>
      <!-- 已领卡：显示获得 + 前往下一节点 -->
      <template v-if="rewardClaimed">
        <p>✅ 已获得「{{ lastClaimedCard }}」</p>
        <button class="solo-btn solo-btn--primary" @click="goNext">
          ➡️ 前往下一节点（{{ nextNodeLabel }}）
        </button>
      </template>
      <!-- 未领卡：3 选 1 -->
      <template v-else>
        <p>选择一张卡加入牌库：</p>
        <div class="reward-row">
          <button
            v-for="id in rewardCandidates"
            :key="id"
            class="reward-card"
            @click="claim(id)"
          >
            <div class="card-name">{{ cardName(id) }}</div>
            <div class="card-cost">⚡{{ cardCostLabel(id) }}</div>
            <div class="card-desc">{{ cardDesc(id) }}</div>
          </button>
        </div>
      </template>
    </section>

    <!-- ═══ 事件 ═══ -->
    <section v-else-if="uiMode === 'event'" class="solo-event">
      <h2 class="panel-title">{{ eventData?.title }}</h2>
      <p class="event-desc">{{ eventData?.desc }}</p>
      <!-- 结算结果 -->
      <div v-if="eventResult" class="event-result">
        <p>{{ eventResultText }}</p>
        <button class="solo-btn solo-btn--primary" @click="goNext">
          ➡️ 前往下一节点（{{ nextNodeLabel }}）
        </button>
      </div>
      <!-- 选项：检定项不显示 DC，只显示「需 N 点以上」+ 成功率 -->
      <div v-else class="event-options">
        <button
          v-for="(opt, i) in eventData?.options"
          :key="i"
          class="solo-btn solo-btn--option"
          @click="resolveEvent(i)"
        >
          <span class="event-opt-text">{{ opt.text }}</span>
          <span v-if="opt.type === 'check'" class="event-opt-check" style="opacity: 0.75">
            · {{ optHint(opt) }}（成功率 {{ optRate(opt) }}）
          </span>
        </button>
      </div>
    </section>

    <!-- ═══ 商店 ═══ -->
    <section v-else-if="uiMode === 'shop'" class="solo-shop">
      <h2 class="panel-title">🛒 商店</h2>
      <div class="shop-section">
        <p><b>买卡</b>（普通 {{ SHOP_PRICE.buyCommon }} / 稀有 {{ SHOP_PRICE.buyRare }}）：</p>
        <div class="shop-cards">
          <button
            v-for="id in shopList"
            :key="id"
            class="shop-card"
            @click="shopSelected = id"
          >
            <span class="card-name">{{ cardName(id) }}</span>
            <span class="card-cost">⚡{{ cardCostLabel(id) }}</span>
            <span class="card-price">{{ shopBuyPrice(id) }}💰</span>
          </button>
        </div>
      </div>
      <div class="shop-actions">
        <button class="solo-btn" @click="removePicker = true">🗑 删卡（{{ removePrice }}💰）</button>
        <button class="solo-btn" @click="heal()">💖 回满（{{ healPrice }}💰）</button>
      </div>
      <p v-if="shopMsg" class="battle-msg">{{ shopMsg }}</p>
      <button class="solo-btn solo-btn--primary" @click="solo.completeNode()">
        ➡️ 前往下一节点（{{ nextNodeLabel }}）
      </button>
    </section>

    <!-- 商店卡牌详情 / 确认购买 -->
    <div v-if="shopSelected" class="played-detail" @click="shopSelected = null">
      <div class="played-detail__card" @click.stop>
        <h3 class="detail-title">{{ cardName(shopSelected) }}</h3>
        <p class="detail-meta">
          ⚡{{ cardCostLabel(shopSelected) }} · {{ rarityLabel(shopSelected) }}
          <template v-if="ownedCount(shopSelected) > 0">
            · 已拥有 ×{{ ownedCount(shopSelected) }}
          </template>
        </p>
        <p class="detail-desc">{{ cardDesc(shopSelected) }}</p>
        <p class="detail-price">
          价格 <b>{{ shopBuyPrice(shopSelected) }} 💰</b>
          <span class="detail-gold">（你有 {{ player.gold }} 💰）</span>
        </p>
        <p v-if="player.gold < shopBuyPrice(shopSelected)" class="detail-warn">
          金币不足
        </p>
        <div class="detail-actions">
          <button
            class="solo-btn solo-btn--primary"
            :disabled="player.gold < shopBuyPrice(shopSelected)"
            @click="confirmBuy"
          >
            确认购买
          </button>
          <button class="solo-btn solo-btn--ghost" @click="shopSelected = null">
            取消
          </button>
        </div>
      </div>
    </div>

    <!-- 删卡选择弹层 -->
    <div v-if="removePicker" class="played-detail" @click="removePicker = false">
      <div class="played-detail__card" @click.stop>
        <h3 class="detail-title">🗑 选择要删除的卡（{{ removePrice }}💰）</h3>
        <div class="remove-list">
          <button
            v-for="(cnt, id) in player.deck"
            :key="id"
            class="solo-btn solo-btn--option"
            @click="removeCardPick(id)"
          >
            {{ cardName(id) }} ×{{ cnt }}
          </button>
          <p v-if="Object.keys(player.deck).length === 0" class="enemy-hand-empty">
            牌库为空，无卡可删
          </p>
        </div>
        <button class="solo-btn solo-btn--small" @click="removePicker = false">
          取消
        </button>
      </div>
    </div>

    <!-- ═══ 营地 ═══ -->
    <section v-else-if="uiMode === 'camp'" class="solo-camp">
      <h2 class="panel-title">🏕️ 营地</h2>
      <p>休整一番：回血或升级一张卡</p>
      <div class="camp-actions">
        <button class="solo-btn" @click="campHeal()">💖 回满（{{ healPrice }}💰）</button>
        <button
          v-for="(cnt, id) in player.deck"
          :key="id"
          class="solo-btn solo-btn--ghost"
          @click="campUpgrade(id)"
        >
          ⬆ {{ cardName(id) }}（{{ SHOP_PRICE.upgrade }}💰）
        </button>
      </div>
      <p v-if="shopMsg" class="battle-msg">{{ shopMsg }}</p>
      <button class="solo-btn solo-btn--primary" @click="solo.completeNode()">
        ➡️ 前往下一节点（{{ nextNodeLabel }}）
      </button>
    </section>

    <!-- ═══ 结算 ═══ -->
    <section v-else-if="uiMode === 'gameover'" class="solo-gameover">
      <h2 class="panel-title" :class="soloState.victory ? 'title-win' : 'title-lose'">
        {{ soloState.victory ? "🏆 通关" : "💀 游戏结束" }}
      </h2>
      <p v-if="soloState.victory" class="gameover-sub">3 章全部通过</p>
      <p>等级 {{ player.level }} · 金币 {{ player.gold }} · 牌库 {{ deckTotal }} 张</p>
      <div class="gameover-actions">
        <button class="solo-btn solo-btn--primary" @click="restart">
          {{ soloState.victory ? "🔄 再来一局" : "🔄 重新开始" }}
        </button>
        <button class="solo-btn solo-btn--ghost" @click="goMenu">🏠 返回主菜单</button>
      </div>
    </section>

    <!-- 开发日志（钱袋连点 3 下打开） -->
    <DevLogPanel ref="devLogRef" :entries="soloState.devLog.entries" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from "vue";
import type { ComputedRef } from "vue";
import {
  SOLO_CARDS,
  SOLO_ENEMIES,
  SHOP_PRICE,
  CARD_RARITY,
  NODE_META,
  SOLO_CHAR_IDS,
  SOLO_CHARACTERS,
  SOLO_CHAPTERS,
} from "./logic/soloConstants.js";
import { describeSoloCard, soloCardCostLabel } from "./logic/soloCards.js";
import { previewPokerPick } from "./logic/soloCombat.js";
import { getSoloCharMeta, soloMechanicStatus } from "./logic/soloCharMeta.js";
import type { SoloCharMeta } from "./logic/soloCharMeta.js";
import { buildSoloMechanicDetail, buildSoloStatusView } from "./logic/soloStatus.js";
import type { SoloMechanicDetail, SoloStatusChip } from "./logic/soloStatus.js";
import { rollCardCandidates, shopCatalog } from "./logic/solo.js";
import { SOLO_EVENTS, checkHint, checkSuccessRate } from "./logic/soloEvents.js";
import type {
  SoloCombatState,
  SoloEventDef,
  SoloEventOption,
  SoloMapNode,
  SoloPlayedCard,
  SoloState,
} from "./logic/types.js";
import type { SoloController } from "./useSoloController.js";
import DevLogPanel from "../components/DevLogPanel.vue";
import { useSoundSync } from "../bridge/useSoundSync.js";

declare global {
  interface Window {
    /** 调试钩子：浏览器控制台可查单机状态 */
    __SOLO_STATE__?: SoloState;
  }
}

/**
 * 类型层收窄：模板已按 uiMode 分支 / v-if 保证非空，
 * 运行时该值仍可能为 null（与迁移前的 JS 行为一致）。
 */
function nonNullRef<T>(value: ComputedRef<T | null>): ComputedRef<T> {
  return value as ComputedRef<T>;
}

onMounted(() => {
  // 调试钩子：浏览器控制台可查 solo 状态（window.__SOLO_STATE__）
  window.__SOLO_STATE__ = soloState;
});

const props = defineProps<{ solo: SoloController }>();
const emit = defineEmits<{ (e: "quit"): void }>();
const solo = props.solo;

const player = computed(() => soloState.player);
const combat = nonNullRef<SoloCombatState>(computed(() => soloState.combat));
// 顶层解构 ref/reactive：嵌套在 props 对象里的 ref 模板不会自动解包，必须提为顶层变量
const uiMode = solo.uiMode;
const battleMsg = solo.battleMsg;
const soloState = solo.soloState;
const eventResult = solo.eventResult;
const rewardClaimed = solo.rewardClaimed;

// ---- 入口：子模式 / 角色选择 ----
const entryStage = solo.entryStage;
const entryHasSave = ref<boolean>(solo.hasSoloSave());
const entryMsg = ref<string>("");

/** 入口「继续上次」：沿用控制器现有读档（成功后 entryStage 由控制器切到 none） */
function continueSave(): void {
  if (solo.loadSolo()) {
    entryMsg.value = "";
    return;
  }
  entryMsg.value = "存档读取失败，请重新开始";
}

/** 角色选择「开始」：按所选角色建局 */
function startRun(charId: number): void {
  solo.initSolo(charId);
}

/** 角色显示名（未注册 id 兜底，避免旧档显示空白） */
function characterName(id: number): string {
  return SOLO_CHARACTERS[id]?.name ?? `角色 ${id}`;
}
function characterTitle(id: number): string {
  return SOLO_CHARACTERS[id]?.title ?? "";
}
/** 本命流派 + 机制一句话（未登记角色回落到 title） */
function charMeta(id: number): SoloCharMeta {
  return getSoloCharMeta(id, SOLO_CHARACTERS[id]?.title ?? "");
}
/** 初始卡组（卡名 × 数量） */
function charDeck(id: number): Array<{ cardId: string; count: number }> {
  const deck = SOLO_CHARACTERS[id]?.startDeck ?? {};
  return Object.entries(deck).map(([cardId, count]) => ({ cardId, count }));
}

// ---- 章节条 / 换章提示 ----
const chapterTitle = computed<string>(
  () => SOLO_CHAPTERS[soloState.chapter - 1]?.title ?? soloState.chapterTitle,
);
const chapterFlash = ref<{ text: string; key: number } | null>(null);
watch(
  () => soloState.chapter,
  (now, prev) => {
    if (now <= prev) return; // 开局第 1 章 / 重开回退不闪，只在推进时提示
    const key = Date.now();
    chapterFlash.value = { text: `⚡ 进入第 ${now} 章`, key };
    setTimeout(() => {
      if (chapterFlash.value?.key === key) chapterFlash.value = null;
    }, 1500);
  },
);

// ---- 战斗内：角色机制行（可点击查看说明） ----
const mechanicStatus = computed<string>(() => {
  const c = combat.value;
  if (!c) return "";
  return soloMechanicStatus(player.value.charId, c) ?? "";
});
const mechanicDetailOpen = ref(false);
const mechanicDetail = computed<SoloMechanicDetail | null>(() =>
  buildSoloMechanicDetail(soloState),
);

// ---- 战斗内：双方状态条（纯逻辑派生，UI 只渲染；选中态双方各自独立）----
const soloStatus = computed(() => buildSoloStatusView(soloState));
const playerStatuses = computed<SoloStatusChip[]>(() => soloStatus.value.player);
const enemyStatuses = computed<SoloStatusChip[]>(() => soloStatus.value.enemy);

const selectedPlayerStatus = ref<string | null>(null);
const selectedEnemyStatus = ref<string | null>(null);

function togglePlayerStatus(id: string): void {
  selectedPlayerStatus.value = selectedPlayerStatus.value === id ? null : id;
}
function toggleEnemyStatus(id: string): void {
  selectedEnemyStatus.value = selectedEnemyStatus.value === id ? null : id;
}

/** 选中的标签（状态消失后自动回落为 null，说明栏随之收起） */
const selectedPlayerChip = computed<SoloStatusChip | null>(
  () => playerStatuses.value.find((chip) => chip.id === selectedPlayerStatus.value) ?? null,
);
const selectedEnemyChip = computed<SoloStatusChip | null>(
  () => enemyStatuses.value.find((chip) => chip.id === selectedEnemyStatus.value) ?? null,
);

// 换一场战斗（combat 对象被替换）时收起所有展开的说明栏，避免跨战斗残留
watch(
  () => soloState.combat,
  () => {
    mechanicDetailOpen.value = false;
    selectedPlayerStatus.value = null;
    selectedEnemyStatus.value = null;
  },
);

// 音效桥接：监听 soloState.soundQueue → SoundManager 播放
// 放在 setup 顶层（组件作用域内），卸载时 watch 自动清理，避免重复叠加；
// 必须在 soloState 定义之后（否则 TDZ 报错）
useSoundSync(soloState);

// 下一节点标签 + 前往
const nextNodeLabel = computed(() => solo.nextNodeInfo()?.label || "？");
function goNext(): void {
  solo.goNext();
}

// 事件结算文案
const eventResultText = computed<string>(() => {
  const r = eventResult.value;
  if (!r) return "";
  if (r.outcome?.dead) return "💀 你在事件中倒下了…";
  const parts: string[] = [];
  if (r.outcome?.note) parts.push(r.outcome.note);
  if (r.outcome?.gold) parts.push(`金币 ${r.outcome.gold > 0 ? "+" : ""}${r.outcome.gold}`);
  if (r.outcome?.hp) parts.push(`HP ${r.outcome.hp > 0 ? "+" : ""}${r.outcome.hp}`);
  if (r.outcome?.healFull) parts.push("HP 回满");
  if (r.outcome?.attrPoint) parts.push(`属性点 +${r.outcome.attrPoint}`);
  if (r.outcome?.gainedCard) parts.push(`获得卡牌「${gainedCardNames(r.outcome.gainedCard)}」`);
  if (r.outcome?.removedCard) parts.push(`失去卡牌「${cardName(r.outcome.removedCard)}」`);
  if (r.check && !r.check.success) parts.push(`（检定失败：总点数 ${r.check.total}）`);
  return parts.join("，") || "事件完成";
});

/** 多张卡片的 gainedCard 用逗号拼接，展示时拆成卡名 */
function gainedCardNames(ids: string): string {
  return ids
    .split(",")
    .filter((id) => id)
    .map(cardName)
    .join("、");
}

// 已领卡牌名
const lastClaimedCard = computed<string>(() => {
  const c = combat.value;
  return c?.lastReward?.claimedCard || "";
});

// 出牌详情弹层
const selectedPlayed = ref<SoloPlayedCard | null>(null);
// 手牌详情弹层（点「📖 详情」查看）
const viewingCard = ref<string | null>(null);
/** 完整卡牌效果描述（详情弹层用）：类型 + 费用标签 + 全部效果 */
function cardFullDesc(id: string): string {
  const c = SOLO_CARDS[id];
  if (!c) return "";
  const typeName = {
    physical: "物理",
    magic: "法术",
    defense: "防御",
    utility: "功能",
  }[c.type];
  return `【${typeName}】 · 行动力 ${soloCardCostLabel(c)} · ${describeSoloCard(c)}`;
}

/** 伤害飘字（敌方攻击时 -X 红，治疗 +X 绿） */
interface HpFlash {
  dmg: number;
  key: number;
  type?: "damage" | "heal";
}

// 玩家 HP 伤害飘字（敌方攻击时显示 -X，治疗 +绿）
const hpFlash = ref<HpFlash | null>(null);
watch(
  () => player.value.hp,
  (now, prev) => {
    if (prev === now || prev == null) return;
    const key = Date.now();
    const dmg = prev - now;
    hpFlash.value = { dmg: Math.abs(dmg), type: dmg > 0 ? "damage" : "heal", key };
    setTimeout(() => {
      if (hpFlash.value?.key === key) hpFlash.value = null;
    }, 1100);
  },
);

// 敌方 HP 飘字（受击显示 -X）
const enemyHpFlash = ref<HpFlash | null>(null);
watch(
  () => combat.value?.enemyHp,
  (now, prev) => {
    if (prev == null || now == null || prev <= now) return;
    const key = Date.now();
    enemyHpFlash.value = { dmg: prev - now, key };
    setTimeout(() => {
      if (enemyHpFlash.value?.key === key) enemyHpFlash.value = null;
    }, 1100);
  },
);

// 敌人头像 emoji（按敌人 key 查强度档次）
const ENEMY_EMOJIS: Record<string, string> = { normal: "👺", elite: "😈", boss: "👹" };
function enemyEmoji(key: string): string {
  const kind = SOLO_ENEMIES[key]?.kind;
  return (kind && ENEMY_EMOJIS[kind]) || "👹";
}

// 扑克选择（选 2 张 → 预览 → 确认）
const selectedActs = ref<number[]>([]);
function onPickPoker(i: number): void {
  const c = combat.value;
  if (!c) return;
  const picked = selectedActs.value;
  if (picked.includes(i)) {
    selectedActs.value = picked.filter((x) => x !== i);
    return;
  }
  if (picked.length < 2) {
    selectedActs.value = [...picked, i];
  }
  // 选满 2 张后等待玩家点「确认」（第 3 张自动为抽牌数）
}
function resetPokerPick(): void {
  selectedActs.value = [];
}
/** 选牌数值预览（选满 2 张时显示）；算法与 pickPoker 同源，避免预览与实际结算不一致 */
const pokerPreview = computed(() => {
  const c = combat.value;
  if (!c || c.phase !== "pick-poker" || selectedActs.value.length !== 2) {
    return null;
  }
  return previewPokerPick(soloState, selectedActs.value[0], selectedActs.value[1]);
});
function confirmPokerPick(): void {
  const c = combat.value;
  const picked = selectedActs.value;
  if (!c || picked.length !== 2) return;
  // 3 张里选 2 张，剩余那张必然是抽牌数
  const drawIdx = [0, 1, 2].find((i) => !picked.includes(i)) ?? 0;
  solo.doPickPoker(picked[0], picked[1], drawIdx);
  selectedActs.value = [];
}

// 出牌数量选择
const pickingId = ref<string | null>(null);
const pickCount = ref<number>(1);
function onPickCard(id: string): void {
  pickingId.value = pickingId.value === id ? null : id;
  pickCount.value = 1;
}
function confirmPlay(): void {
  const id = pickingId.value;
  if (!id) return; // 未选中手牌时按钮不渲染，这里只是类型收窄
  solo.doPlayCard(id, pickCount.value);
  pickingId.value = null;
}
function cancelPick(): void {
  pickingId.value = null;
}

// 奖励候选
const rewardCandidates = ref<string[]>([]);
watch(
  () => uiMode.value,
  (m) => {
    if (m === "reward") {
      const rarity = combat.value?.lastReward?.rarity || "common";
      rewardCandidates.value = rollCardCandidates(rarity);
    }
    if (m === "map" || m === "battle") selectedActs.value = [];
  },
);
function claim(id: string): void {
  solo.claimReward(id);
}

// 事件：控制器进入节点时锁定本次事件（旧档节点带 eventId 时兜底按 id 取）
const eventData = computed<SoloEventDef | null>(() => {
  const node = soloState.mapNodes[soloState.nodeIndex];
  if (node?.type !== "event") return null;
  return soloState.pendingEvent ?? SOLO_EVENTS[node.eventId ?? ""] ?? null;
});
function resolveEvent(i: number): void {
  solo.resolveEventOption(i);
}
/** 检定提示：「力量 · 需 8 点以上」/「力量 · 必定成功」/「力量 · 几乎不可能」 */
function optHint(opt: SoloEventOption): string {
  return checkHint(soloState, opt);
}
/** 检定成功率百分比（♥ 失败重抽计入） */
function optRate(opt: SoloEventOption): string {
  return `${Math.round(checkSuccessRate(soloState, opt) * 100)}%`;
}

// 商店
const shopList = computed<string[]>(() => shopCatalog(soloState));
const shopMsg = ref<string>("");
/** 商店里点开的卡（先看详情，再确认购买） */
const shopSelected = ref<string | null>(null);
function ownedCount(id: string): number {
  return soloState.player.deck[id] || 0;
}
function rarityLabel(id: string): string {
  const rarity = cardRarity(id);
  if (rarity === "legend") return "传说";
  if (rarity === "rare") return "稀有";
  return "普通";
}
function confirmBuy(): void {
  const id = shopSelected.value;
  if (!id) return;
  buyCard(id);
  shopSelected.value = null;
}
function buyCard(id: string): void {
  const r = solo.doShopBuy(id);
  shopMsg.value = r.ok ? `买了 ${cardName(id)}` : r.reason || "";
}
const removePrice = computed<number>(() => {
  return (
    SHOP_PRICE.removeBase +
    soloState.player.removedCount * SHOP_PRICE.removeIncrement
  );
});
// 删卡选择弹层
const removePicker = ref<boolean>(false);
function removeCardPick(id: string): void {
  const r = solo.doShopRemove(id);
  shopMsg.value = r.ok ? `删掉了 ${cardName(id)}` : r.reason || "";
  removePicker.value = false;
}
const healPrice = computed<number>(() => {
  const need = player.value.maxHp - player.value.hp;
  return Math.ceil(need / SHOP_PRICE.healPer5) * SHOP_PRICE.healPer5;
});
function heal(): void {
  const r = solo.doShopHeal();
  shopMsg.value = r.ok ? `回复 ${r.healed} HP` : r.reason || "";
}

// 营地
function campHeal(): void {
  const r = solo.doCampHeal();
  shopMsg.value = r.ok ? `回复 ${r.healed} HP` : r.reason || "";
}
function campUpgrade(id: string): void {
  const r = solo.doCampUpgrade(id);
  shopMsg.value = r.ok ? `升级了 ${cardName(id)}` : r.reason || "";
}

// 结算
const deckTotal = computed<number>(() =>
  Object.values(player.value.deck).reduce((a, b) => a + b, 0),
);
function restart(): void {
  // 同角色重开（不再固定回到默认角色）
  solo.initSolo(player.value.charId);
}
function goMenu(): void {
  solo.quitSolo();
  emit("quit");
}

// 保存并退出（回主菜单，主菜单可「继续单机」读档）
function saveAndQuit(): void {
  solo.saveSolo();
  goMenu();
}

// 开发日志：钱袋连点 3 下（2 秒内）打开，点击时显示进度
const devLogRef = ref<InstanceType<typeof DevLogPanel> | null>(null);
const goldClicks = ref<number>(0);
let goldClickTimer: ReturnType<typeof setTimeout> | null = null;
function onGoldClick(): void {
  goldClicks.value += 1;
  if (goldClickTimer) clearTimeout(goldClickTimer);
  if (goldClicks.value >= 3) {
    devLogRef.value?.toggleDevLog();
    goldClicks.value = 0;
  } else {
    goldClickTimer = setTimeout(() => {
      goldClicks.value = 0;
    }, 2000);
  }
}

// 工具
function cardName(id: string): string {
  return SOLO_CARDS[id]?.name || id;
}
/** 费用标签（死守等「消耗全部行动力」的卡显示「全部」，逻辑层生成） */
function cardCostLabel(id: string): string {
  const c = SOLO_CARDS[id];
  return c ? soloCardCostLabel(c) : "?";
}
/** 卡面效果描述（逻辑层统一生成，覆盖全部效果字段） */
function cardDesc(id: string): string {
  const c = SOLO_CARDS[id];
  return c ? describeSoloCard(c) : "";
}
function cardRarity(id: string): string {
  return CARD_RARITY[id] || "common";
}
/** 商店买卡价格（按稀有度表） */
function shopBuyPrice(id: string): number {
  return cardRarity(id) === "rare"
    ? SHOP_PRICE.buyRare
    : SHOP_PRICE.buyCommon;
}
function nodeIcon(node: SoloMapNode): string {
  return NODE_META[node.type]?.icon || "•";
}
function nodeName(node: SoloMapNode): string {
  return NODE_META[node.type]?.name || node.type;
}
</script>

<style scoped src="./solo-shell.css"></style>
