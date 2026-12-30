import dedent from "dedent"
import { describe, test } from "vitest"
import { HerbStateValidReadsRule } from "../../src/rules/herb-state-valid-reads.js"
import { createLinterTest } from "../helpers/linter-test-helper.js"

const { assertNoOffenses, expectOffense, assertOffenses } = createLinterTest(HerbStateValidReadsRule)

describe("HerbStateValidReadsRule", () => {
  test("allows bare reads, predicates, equality and case over a state", () => {
    assertNoOffenses(dedent`
      <%# herb:state (pending: false, attempts: 0, sort: "name") %>
      <p><%= attempts %></p>
      <% if pending? %>Sending<% else %>Sent<% end %>
      <% if sort == "name" %>By name<% elsif sort == "date" %>By date<% end %>
      <% case sort %>
      <% when "name" %>By name
      <% when "date" %>By date
      <% end %>
    `)
  })

  test("allows expressions that mention no state", () => {
    assertNoOffenses(dedent`
      <%# herb:state (pending: false) %>
      <% if current_user.admin? %>Admin<% end %>
      <p><%= message.body %></p>
    `)
  })

  test("allows a state named in a tag helper's action attribute", () => {
    assertNoOffenses(dedent`
      <%# herb:state (count: 0) %>
      <%= tag.button "More", data: { herb_increment: "count" } %>
    `)
  })

  test("still flags a state read beside an action attribute", () => {
    expectOffense("`count + 1` computes with the state `count`. The client cannot run Ruby to keep the result current. Show the value with `<%= count %>`, or declare a second state for the computed answer and set it from app code.")

    assertOffenses(dedent`
      <%# herb:state (count: 0) %>
      <%= tag.button "More", data: { herb_increment: "count" }, title: count + 1 %>
    `)
  })

  test("flags a computed value read", () => {
    expectOffense("`attempts + 1` computes with the state `attempts`. The client cannot run Ruby to keep the result current. Show the value with `<%= attempts %>`, or declare a second state for the computed answer and set it from app code.")

    assertOffenses(dedent`
      <%# herb:state (attempts: 0) %>
      <p><%= attempts + 1 %></p>
    `)
  })

  test("allows a state as an interpolated attribute's only output", () => {
    assertNoOffenses(dedent`
      <%# herb:state (status: "") %>
      <div class="row-<%= status %>">x</div>
    `)
  })

  test("flags a state mixed with other dynamics in an interpolated attribute", () => {
    expectOffense("`status` reads a state inside an interpolated attribute that mixes other dynamic parts. A state write cannot supply the other values. Give the state its own attribute, or its own output outside this one.")

    assertOffenses(dedent`
      <%# herb:state (status: "") %>
      <div class="row-<%= status %>-<%= @kind %>">x</div>
    `)
  })

  test("allows an ordered comparison on an integer state", () => {
    assertNoOffenses(dedent`
      <%# herb:state (attempts: 0) %>
      <% if attempts > 3 %>Too many<% end %>
      <% if attempts <= 1 %>Fresh<% end %>
    `)
  })

  test("allows comparing two states of one kind", () => {
    assertNoOffenses(dedent`
      <%# herb:state (counter1: 0, counter2: 5) %>
      <% if counter1 > counter2 %>Ahead<% end %>
      <% if counter1 == counter2 %>Tied<% end %>
    `)
  })

  test("flags comparing states of different kinds", () => {
    expectOffense("`sort == attempts` compares the String state `sort` with the Integer state `attempts`, so it can never match. Compare values of the same kind, or redeclare one of the two states.")

    assertOffenses(dedent`
      <%# herb:state (sort: "name", attempts: 0) %>
      <% if sort == attempts %>x<% end %>
    `)
  })

  test("flags ordering non-integer states against each other", () => {
    expectOffense("`sort > other` orders the String state `sort` against the String state `other`. Ordering compares numbers. Make both sides Integers, or compare them with `==` instead.")

    assertOffenses(dedent`
      <%# herb:state (sort: "name", other: "x") %>
      <% if sort > other %>x<% end %>
    `)
  })

  test("allows a negated equality of the state's own kind", () => {
    assertNoOffenses(dedent`
      <%# herb:state (sort: "name") %>
      <% if sort != "date" %>Named<% end %>
    `)
  })

  test("flags a negated equality against another kind", () => {
    expectOffense('`sort != 3` compares the String state `sort` against an Integer literal, so it always matches. Compare it against a String literal, like `sort == \"name\"`.')

    assertOffenses(dedent`
      <%# herb:state (sort: "name") %>
      <% if sort != 3 %>x<% end %>
    `)
  })

  test("flags ordering a string state", () => {
    expectOffense("`sort > \"a\"` orders the String state `sort`. Ordering compares numbers. Declare `sort` as an Integer, like `(sort: 0)`, or compare it with `==` instead.")

    assertOffenses(dedent`
      <%# herb:state (sort: "name") %>
      <% if sort > "a" %>x<% end %>
    `)
  })

  test("flags ordering against a non-integer literal", () => {
    expectOffense("`attempts > \"a\"` orders the state `attempts` against a String literal. Ordering compares numbers. Compare \`attempts\` against an Integer literal, like \`attempts > 0\`.")

    assertOffenses(dedent`
      <%# herb:state (attempts: 0) %>
      <% if attempts > "a" %>x<% end %>
    `)
  })

  test("flags a computed condition", () => {
    expectOffense("`attempts * 2 > 3` computes with the state `attempts`. The client resolves each condition itself and cannot run Ruby to pick a branch. Read `attempts` bare, like `<% if attempts %>`, or compare it to a literal, like `attempts == 0`.")

    assertOffenses(dedent`
      <%# herb:state (attempts: 0) %>
      <% if attempts * 2 > 3 %>Too many<% end %>
    `)
  })

  test("allows a state read through unless", () => {
    assertNoOffenses(dedent`
      <%# herb:state (pending: false) %>
      <% unless pending %>Idle<% else %>Busy<% end %>
    `)
  })

  test("flags a computed unless condition", () => {
    expectOffense("`attempts * 2 > 3` computes with the state `attempts`. The client resolves each condition itself and cannot run Ruby to pick a branch. Read `attempts` bare, like `<% if attempts %>`, or compare it to a literal, like `attempts == 0`.")

    assertOffenses(dedent`
      <%# herb:state (attempts: 0) %>
      <% unless attempts * 2 > 3 %>Fine<% end %>
    `)
  })

  test("allows the `?` spelling on a state that can be falsy", () => {
    assertNoOffenses(dedent`
      <%# herb:state (pending: false, missing: nil, draft: "", shown: draft?) %>
      <% if pending? %>Sending<% end %>
      <% if missing? %>Missing<% end %>
      <% if shown %>Shown<% end %>
    `)
  })

  test("flags a nil check on a state that can never be nil", () => {
    expectOffense('`draft.nil?` reads the String state `draft` as a nil check. Only a Nil state can be nil, so it can never match. Ask `draft.empty?`, `.blank?` or `.present?`, compare it to a literal, like `draft == ""`, or declare it with a `nil` default.')

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <% if draft.nil? %>x<% end %>
    `)
  })

  test("flags the same nil check written as a comparison", () => {
    expectOffense('`draft != nil` reads the String state `draft` as a nil check. Only a Nil state can be nil, so it always matches. Ask `draft.empty?`, `.blank?` or `.present?`, compare it to a literal, like `draft == ""`, or declare it with a `nil` default.')

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <% if draft != nil %>x<% end %>
    `)
  })

  test("allows a nil check on the kinds that really can be nil", () => {
    assertNoOffenses(dedent`
      <%# herb:state (missing: nil, thing: @thing) %>
      <% if missing.nil? %>x<% end %>
      <% if thing.nil? %>y<% end %>
    `)
  })

  test("flags a bare condition on a state that can never be falsy", () => {
    expectOffense('`draft` reads the String state `draft` as a presence. Only `nil` and `false` are falsy in Ruby, so the condition is always true. Ask `draft.empty?`, `.blank?` or `.present?`, compare it to a literal, like `draft == ""`, or declare it as a boolean.')

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <% if draft %>Drafted<% else %>Empty<% end %>
    `)
  })

  test("flags the `?` spelling of that condition the same way", () => {
    expectOffense("`attempts?` reads the Integer state `attempts` as a presence. Only `nil` and `false` are falsy in Ruby, so the condition is always true. Ask `attempts.zero?`, `.one?` or `.positive?`, compare it to a literal, like `attempts == 0`, or declare it as a boolean.")

    assertOffenses(dedent`
      <%# herb:state (attempts: 0) %>
      <% if attempts? %>Tried<% end %>
    `)
  })

  test("flags an `unless` on a state that can never be falsy", () => {
    expectOffense("`unless tab` reads the Symbol state `tab` as a presence. Only `nil` and `false` are falsy in Ruby, so the condition is always false. Ask `tab.empty?`, compare it to a literal, like `tab == :first`, or declare it as a boolean.")

    assertOffenses(dedent`
      <%# herb:state (tab: :first) %>
      <% unless tab %>Tabbed<% end %>
    `)
  })

  test("flags a comparison against a non-literal", () => {
    expectOffense('`sort == params[:sort]` compares the state `sort` against `params[:sort]`, which is not a literal. The client resolves a comparison by looking the state up, so it has no value for the other side. Compare `sort` to a literal, like `sort == "name"`, or declare a state for `params[:sort]` and set it from app code.')

    assertOffenses(dedent`
      <%# herb:state (sort: "name") %>
      <% if sort == params[:sort] %>Current<% end %>
    `)
  })

  test("flags a comparison against a literal of another type", () => {
    expectOffense("`sort == 3` compares the String state `sort` against an Integer literal, so it can never match. Compare it against a String literal, like `sort == \"name\"`.")

    assertOffenses(dedent`
      <%# herb:state (sort: "name") %>
      <% if sort == 3 %>Odd<% end %>
    `)
  })

  test("allows a comparison against nil on a state that can hold one", () => {
    assertNoOffenses(dedent`
      <%# herb:state (error: nil, sort: "name") %>
      <% if error == nil %>Unset<% end %>
    `)
  })

  test("flags a symbol state compared against a string", () => {
    expectOffense("`tab == \"profile\"` compares the Symbol state `tab` against a String literal, so it can never match. Compare it against a Symbol literal, like `tab == :profile`.")

    assertOffenses(dedent`
      <%# herb:state (tab: :profile) %>
      <% if tab == "profile" %>Profile<% end %>
    `)
  })

  test("flags a stateless arm inside a state-driven conditional", () => {
    expectOffense("`current_user.admin?` sits in a state-driven conditional but reads no state. The client resolves every arm, so an arm it cannot answer would never be chosen. Read a state in this arm, or move this branch into its own conditional.")

    assertOffenses(dedent`
      <%# herb:state (pending: false) %>
      <% if pending? %>Sending<% elsif current_user.admin? %>Admin<% else %>Sent<% end %>
    `)
  })

  test("allows a server conditional whose first arm reads no state", () => {
    assertNoOffenses(dedent`
      <%# herb:state (pending: false) %>
      <% if current_user.admin? %>Admin<% else %>Member<% end %>
    `)
  })

  test("allows a server conditional with a state arm between server arms", () => {
    assertNoOffenses(dedent`
      <%# herb:state (pending: false) %>
      <% if current_user.admin? %>Admin<% elsif pending? %>Sending<% elsif current_user.guest? %>Guest<% end %>
    `)
  })

  test("allows a computed arm after a first arm that reads no state", () => {
    assertNoOffenses(dedent`
      <%# herb:state (attempts: 0) %>
      <% if current_user.admin? %>Admin<% elsif attempts * 2 > 3 %>Retrying<% end %>
    `)
  })

  test("flags a computed elsif condition once", () => {
    expectOffense("`attempts * 2 > 3` computes with the state `attempts`. The client resolves each condition itself and cannot run Ruby to pick a branch. Read `attempts` bare, like `<% if attempts %>`, or compare it to a literal, like `attempts == 0`.")

    assertOffenses(dedent`
      <%# herb:state (pending: false, attempts: 0) %>
      <% if pending? %>Sending<% elsif attempts * 2 > 3 %>Retrying<% end %>
    `)
  })

  test("flags an elsif condition that is always true once", () => {
    expectOffense("`attempts?` reads the Integer state `attempts` as a presence. Only `nil` and `false` are falsy in Ruby, so the condition is always true. Ask `attempts.zero?`, `.one?` or `.positive?`, compare it to a literal, like `attempts == 0`, or declare it as a boolean.")

    assertOffenses(dedent`
      <%# herb:state (pending: false, attempts: 0) %>
      <% if pending? %>Sending<% elsif attempts? %>Retrying<% end %>
    `)
  })

  test("checks a conditional nested inside an elsif body", () => {
    expectOffense("`attempts * 2 > 3` computes with the state `attempts`. The client resolves each condition itself and cannot run Ruby to pick a branch. Read `attempts` bare, like `<% if attempts %>`, or compare it to a literal, like `attempts == 0`.")

    assertOffenses(dedent`
      <%# herb:state (pending: false, failed: false, attempts: 0) %>
      <% if pending? %>Sending<% elsif failed? %><% if attempts * 2 > 3 %>Retrying<% end %><% end %>
    `)
  })

  test("allows combos of state conditions", () => {
    assertNoOffenses(dedent`
      <%# herb:state (pending: false, failed: false, counter1: 0, counter2: 5) %>
      <% if counter1 > 0 && counter2 < 10 %>In range<% else %>Out<% end %>
      <% if pending? || failed? %>Busy<% else %>Idle<% end %>
      <% unless pending? || failed? %>Free<% end %>
      <% if pending? && (failed? || counter1 > 2) %>Stuck<% end %>
      <input disabled="<%= pending? || failed? %>">
    `)
  })

  test("flags a combo mixing a state with server code", () => {
    expectOffense("`current_user.admin?` is server Ruby inside a condition that also reads the state `pending`. The client resolves each side of `&&` itself and has no value for this one. Move `current_user.admin?` into its own conditional around this one, or declare a state for it and set it from app code.")

    assertOffenses(dedent`
      <%# herb:state (pending: false) %>
      <% if pending? && current_user.admin? %>Ready<% else %>Not yet<% end %>
    `)
  })

  test("flags the invalid condition inside a combo once", () => {
    expectOffense("`attempts.empty?` reads the Integer state `attempts` with `empty?`. Only a String or a Symbol state can be read with `empty?`. Compare `attempts` to a literal instead, or declare it as a String state.")

    assertOffenses(dedent`
      <%# herb:state (pending: false, attempts: 0) %>
      <% if pending? && attempts.empty? %>x<% end %>
    `)
  })

  test("allows a combo of server conditions", () => {
    assertNoOffenses(dedent`
      <%# herb:state (pending: false) %>
      <% if signed_in? && current_user.admin? %>Admin<% end %>
    `)
  })

  test("infers a derived state's kind for its reads", () => {
    assertNoOffenses(dedent`
      <%# herb:state (pending: false, failed: false, attempts: 0, busy: pending || failed, total: attempts) %>
      <% if busy? %>Busy<% end %>
      <% if total > 3 %>Many<% end %>
    `)
  })

  test("flags a comparison against a derived state's inferred kind", () => {
    expectOffense("`busy == 3` compares the Boolean state `busy` against an Integer literal, so it can never match. Compare it against a Boolean literal.")

    assertOffenses(dedent`
      <%# herb:state (pending: false, failed: false, busy: pending || failed) %>
      <% if busy == 3 %>x<% end %>
    `)
  })

  test("allows tag helper attributes that read a state", () => {
    assertNoOffenses(dedent`
      <%# herb:state (draft: "", agreed: false, pending: false, sort: "name") %>
      <%= tag.input value: draft %>
      <%= tag.input type: "checkbox", checked: agreed %>
      <%= tag.button "Send", disabled: pending? %>
      <%= tag.option "Name", value: "name", selected: sort == "name" %>
    `)
  })

  test("flags a computed tag helper attribute", () => {
    expectOffense("`draft.upcase` computes with the state `draft`. The client cannot run Ruby to keep the result current. Show the value with `<%= draft %>`, or declare a second state for the computed answer and set it from app code.")

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <%= tag.input value: draft.upcase %>
    `)
  })

  test("flags a case that does not switch on a bare state read", () => {
    expectOffense("`case sort.downcase` switches on something other than a bare state read. The client resolves a `case` by looking the state up. Switch on the state itself, like `case sort`.")

    assertOffenses(dedent`
      <%# herb:state (sort: "name") %>
      <% case sort.downcase %>
      <% when "name" %>By name
      <% end %>
    `)
  })

  test("flags a when comparand that is not a literal", () => {
    expectOffense('`when other_sort` on the state `sort` has a comparand that is not a literal. The client resolves a `when` by lookup. List literals instead, like `when "name"`.')

    assertOffenses(dedent`
      <%# herb:state (sort: "name") %>
      <% case sort %>
      <% when other_sort %>Other
      <% end %>
    `)
  })

  test("flags a when comparand of another type", () => {
    expectOffense("`when 3` compares the String state `sort` against a literal of another type, so it can never match. Use a String literal in every arm, like `when \"name\"`.")

    assertOffenses(dedent`
      <%# herb:state (sort: "name") %>
      <% case sort %>
      <% when 3 %>Odd
      <% end %>
    `)
  })

  test("checks nothing in a template with no declarations", () => {
    assertNoOffenses(dedent`
      <% if attempts > 3 %>Too many<% end %>
      <p><%= attempts + 1 %></p>
    `)
  })

  test("allows state reads in a boolean attribute", () => {
    assertNoOffenses(dedent`
      <%# herb:state (draft: "", sending: false) %>
      <p><%= draft %></p>
      <button disabled="<%= draft == "" %>">Send</button>
      <video muted="<%= sending %>"></video>
      <audio loop="<%= sending? %>"></audio>
    `)
  })

  test("flags a mismatched comparand in a boolean attribute", () => {
    expectOffense("`draft == 3` compares the String state `draft` against an Integer literal, so it can never match. Compare it against a String literal, like `draft == \"\"`.")

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <p><%= draft %></p>
      <button disabled="<%= draft == 3 %>">Send</button>
    `)
  })

  test("flags a presence read of a state that is never falsy", () => {
    expectOffense('`disabled="<%= draft %>"` reads the String state `draft` as a presence. Only `nil` and `false` are falsy in Ruby, so the attribute could never turn off. Ask `draft.empty?`, `.blank?` or `.present?`, compare it to a literal, like `draft == ""`, or declare it as a boolean.')

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <p><%= draft %></p>
      <button disabled="<%= draft %>">Send</button>
    `)
  })

  test("flags the predicate spelling of a presence read the same way", () => {
    expectOffense('`disabled="<%= draft? %>"` reads the String state `draft` as a presence. Only `nil` and `false` are falsy in Ruby, so the attribute could never turn off. Ask `draft.empty?`, `.blank?` or `.present?`, compare it to a literal, like `draft == ""`, or declare it as a boolean.')

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <p><%= draft %></p>
      <button disabled="<%= draft? %>">Send</button>
    `)
  })

  test("flags a computed read in a boolean attribute", () => {
    expectOffense('`draft.upcase` computes with the state `draft`. The client resolves each condition itself and cannot run Ruby to pick a branch. Read `draft` bare, like `<% if draft %>`, or compare it to a literal, like `draft == ""`.')

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <p><%= draft %></p>
      <button disabled="<%= draft.upcase %>">Send</button>
    `)
  })

  test("allows a predicate read in a boolean attribute", () => {
    assertNoOffenses(dedent`
      <%# herb:state (draft: "") %>
      <p><%= draft %></p>
      <button disabled="<%= draft.empty? %>">Send</button>
    `)
  })

  test("allows equality in an attribute that is not boolean", () => {
    assertNoOffenses(dedent`
      <%# herb:state (draft: "") %>
      <p><%= draft %></p>
      <button title="<%= draft == "" %>">Send</button>
    `)
  })

  test("allows a comparison as an output", () => {
    assertNoOffenses(dedent`
      <%# herb:state (draft: "") %>
      <p><%= draft == "hello" %></p>
    `)
  })

  test("allows a negated read", () => {
    assertNoOffenses(dedent`
      <%# herb:state (sending: false, draft: "", count: 0, idle: !sending) %>
      <% if !sending %>a<% end %>
      <% if !sending? %>b<% end %>
      <% if not sending %>c<% end %>
      <% if !draft.blank? %>d<% end %>
      <% if !(count > 3) %>e<% end %>
      <% if !count.zero? %>f<% end %>
      <% if !sending && count.zero? %>g<% end %>
      <% if idle %>h<% end %>
      <button disabled="<%= !sending %>">Send</button>
      <p><%= !sending %></p>
    `)
  })

  test("allows a negated combination", () => {
    assertNoOffenses(dedent`
      <%# herb:state (sending: false, draft: "", count: 0) %>
      <% if !(sending && draft == "hi") %>a<% end %>
      <% if !(sending || draft == "hi") %>b<% end %>
      <% if !((draft.length > count) && !(draft == "abc" || count == 0)) %>c<% end %>
    `)
  })

  test("allows a predicate combined with a comparison", () => {
    assertNoOffenses(dedent`
      <%# herb:state (sending: false, draft: "", count: 0) %>
      <% if sending? && draft == "hello" %>a<% end %>
      <% if sending? || draft.blank? %>b<% end %>
      <% if sending? && draft.present? && count.zero? %>c<% end %>
      <% if sending? && (draft == "hello" || count.one?) %>d<% end %>
      <button disabled="<%= sending? && draft == "hello" %>">Send</button>
      <p><%= sending? && draft == "hello" %></p>
    `)
  })

  test("allows a default derived from a predicate combined with a comparison", () => {
    assertNoOffenses(dedent`
      <%# herb:state (sending: false, draft: "", ready: sending? && draft == "hello") %>
      <% if ready %>Ready<% end %>
    `)
  })

  test("allows to_s on a state of any kind", () => {
    assertNoOffenses(dedent`
      <%# herb:state (draft: 3, filter: "all", open: false, note: nil, tab: :first, text: draft.to_s) %>
      <% if draft.to_s == filter %>a<% end %>
      <% if filter == draft.to_s %>b<% end %>
      <% if open.to_s == "true" %>c<% end %>
      <% if note.to_s == "" %>d<% end %>
      <% if tab.to_s == "first" %>e<% end %>
      <p><%= draft.to_s %></p>
      <p><%= text %></p>
    `)
  })

  test("allows a transform compared against another state", () => {
    assertNoOffenses(dedent`
      <%# herb:state (draft: "", count: 0) %>
      <% if draft.length > count %>a<% end %>
      <% if count < draft.length %>b<% end %>
    `)
  })

  test("allows a transform on both sides of a comparison", () => {
    assertNoOffenses(dedent`
      <%# herb:state (draft: "", other: "", longer: draft.length > other.length) %>
      <% if draft.length > other.length %>a<% end %>
      <% if draft.to_s == other.to_s %>b<% end %>
      <% if !(draft.length > other.length) %>c<% end %>
      <% if longer %>d<% end %>
      <p><%= draft.length > other.length %></p>
    `)
  })

  test("flags two transformed sides whose kinds disagree", () => {
    expectOffense("`draft.length > other.to_s` orders the length of the state `draft` against the to_s of the state `other`. Ordering compares numbers. Make both sides Integers, or compare them with `==` instead.")

    assertOffenses(dedent`
      <%# herb:state (draft: "", other: "") %>
      <% if draft.length > other.to_s %>a<% end %>
    `)
  })

  test("flags a transform compared against a state of another kind", () => {
    expectOffense("`draft.length > filter` compares the length of the state `draft` with the String state `filter`, so it can never match. Compare values of the same kind, or redeclare one of the two states.")

    assertOffenses(dedent`
      <%# herb:state (draft: "", filter: "all") %>
      <% if draft.length > filter %>a<% end %>
    `)
  })

  test("allows length and size compared against an Integer", () => {
    assertNoOffenses(dedent`
      <%# herb:state (draft: "", tab: :first, count: 0, width: draft.length) %>
      <% if draft.length > 3 %>a<% end %>
      <% if draft.size == 0 %>b<% end %>
      <% if 3 < draft.length %>c<% end %>
      <% if tab.length > 2 %>d<% end %>
      <% if draft.length > 3 && count.zero? %>e<% end %>
      <p><%= draft.length %></p>
      <p><%= width %></p>
      <button disabled="<%= draft.length > 3 %>">Send</button>
    `)
  })

  test("flags length on a state that is not a String or a Symbol", () => {
    expectOffense("`count.length` reads the Integer state `count` with `length`. Only a String or a Symbol state can be read with `length`. Compare `count` itself instead, like `count == 0`.")

    assertOffenses(dedent`
      <%# herb:state (count: 0) %>
      <% if count.length > 3 %>a<% end %>
    `)
  })

  test("flags a length compared against a literal of another type", () => {
    expectOffense('`draft.length == "x"` compares the length of the state `draft` against a String literal, so it can never match. Compare it against an Integer literal instead.')

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <% if draft.length == "x" %>a<% end %>
    `)
  })

  test("allows every supported predicate on a state of its kind", () => {
    assertNoOffenses(dedent`
      <%# herb:state (draft: "", count: 0, open: false, note: nil) %>
      <% if count.positive? %>Some<% end %>
      <% if draft.blank? %>Blank<% end %>
      <% if draft.present? %>Present<% end %>
      <% if draft.empty? %>Empty<% end %>
      <% if count.zero? %>None<% end %>
      <% if count.one? %>One<% end %>
      <% if note.nil? %>Unset<% end %>
      <% if note.blank? %>No note<% end %>
    `)
  })

  test("flags zero? on a state that is not an Integer", () => {
    expectOffense("`draft.zero?` reads the String state `draft` with `zero?`. Only an Integer state can be read with `zero?`. Compare `draft` to a literal instead, or declare it as an Integer state.")

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <% if draft.zero? %>None<% end %>
    `)
  })

  test("flags one? on a state that is not an Integer", () => {
    expectOffense("`draft.one?` reads the String state `draft` with `one?`. Only an Integer state can be read with `one?`. Compare `draft` to a literal instead, or declare it as an Integer state.")

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <% if draft.one? %>One<% end %>
    `)
  })

  test("flags empty? on a state that is not a String or a Symbol", () => {
    expectOffense("`count.empty?` reads the Integer state `count` with `empty?`. Only a String or a Symbol state can be read with `empty?`. Compare `count` to a literal instead, or declare it as a String state.")

    assertOffenses(dedent`
      <%# herb:state (count: 0) %>
      <% if count.empty? %>None<% end %>
    `)
  })

  test("flags blank? on a state that is never blank", () => {
    expectOffense("`count.blank?` reads the Integer state `count` with `blank?`. Only a Boolean, a String or a Nil state can be read with `blank?`. Compare `count` to a literal instead, or declare it as a Boolean state.")

    assertOffenses(dedent`
      <%# herb:state (count: 0) %>
      <% if count.blank? %>None<% end %>
    `)
  })

  test("flags present? on a state that is always present", () => {
    expectOffense("`tab.present?` reads the Symbol state `tab` with `present?`. Only a Boolean, a String or a Nil state can be read with `present?`. Compare `tab` to a literal instead, or declare it as a Boolean state.")

    assertOffenses(dedent`
      <%# herb:state (tab: :first) %>
      <% if tab.present? %>Tab<% end %>
    `)
  })

  test("flags a method that is not a supported predicate", () => {
    expectOffense("`draft.upcase?` computes with the state `draft`. The client resolves each condition itself and cannot run Ruby to pick a branch. Read `draft` bare, like `<% if draft %>`, or compare it to a literal, like `draft == \"\"`.")

    assertOffenses(dedent`
      <%# herb:state (draft: "") %>
      <% if draft.upcase? %>Loud<% end %>
    `)
  })

  test("allows a server-derived read inside an Async", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (city: "Zurich") %>
      <Async>
        <p><%= Geo.locate(city) %></p>
        <Fallback><p>Looking it up</p></Fallback>
      </Async>
    `)
  })

  test("allows a server-derived read inside a Lazy", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (city: "Zurich") %>
      <Lazy poll="30000">
        <p><%= Geo.locate(city) %></p>
        <Fallback><p>Looking it up</p></Fallback>
      </Lazy>
    `)
  })

  test("flags a server-derived read inside an Async's Fallback", () => {
    expectOffense("`Geo.locate(city)` computes with the state `city`. The client cannot run Ruby to keep the result current. Show the value with `<%= city %>`, or declare a second state for the computed answer and set it from app code.")

    assertOffenses(dedent`
      <%# herb:state (city: "Zurich") %>
      <Async>
        <p>Located</p>
        <Fallback><p><%= Geo.locate(city) %></p></Fallback>
      </Async>
    `)
  })

  test("allows a server-derived read inside a Fragment", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (city: "Zurich") %>
      <input value="<%= city %>">
      <Fragment delay="100" hold="600">
        <p><%= Geo.locate(city) %></p>
        <Fallback><p>Looking it up</p></Fallback>
      </Fragment>
    `)
  })

  test("allows a server-derived condition inside a Fragment", () => {
    assertNoOffenses(dedent`
      <%# herb:state (city: "Zurich") %>
      <Fragment>
        <% if Geo.reachable?(city) %>Nearby<% end %>
        <Fallback>Looking it up</Fallback>
      </Fragment>
    `)
  })

  test("flags a server-derived read inside a Fragment's Fallback", () => {
    expectOffense("`Geo.locate(city)` computes with the state `city`. The client cannot run Ruby to keep the result current. Show the value with `<%= city %>`, or declare a second state for the computed answer and set it from app code.")

    assertOffenses(dedent`
      <%# herb:state (city: "Zurich") %>
      <Fragment>
        <p>Located</p>
        <Fallback><p><%= Geo.locate(city) %></p></Fallback>
      </Fragment>
    `)
  })

  test("flags a server-derived read after a Fragment closes", () => {
    expectOffense("`Geo.locate(city)` computes with the state `city`. The client cannot run Ruby to keep the result current. Show the value with `<%= city %>`, or declare a second state for the computed answer and set it from app code.")

    assertOffenses(dedent`
      <%# herb:state (city: "Zurich") %>
      <Fragment>
        <p>Located</p>
        <Fallback>Looking it up</Fallback>
      </Fragment>
      <p><%= Geo.locate(city) %></p>
    `)
  })

  test("still flags a predicate no kind answers inside a Fragment", () => {
    expectOffense("`count.empty?` reads the Integer state `count` with `empty?`. Only a String or a Symbol state can be read with `empty?`. Compare `count` to a literal instead, or declare it as a String state.")

    assertOffenses(dedent`
      <%# herb:state (count: 0) %>
      <Fragment>
        <% if count.empty? %>None<% end %>
        <Fallback>Counting</Fallback>
      </Fragment>
    `)
  })

  test("allows a state as a render call's state binding", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (expanded: false) %>
      <%= render "shared/album_card", album: album, state: { open: expanded } %>
    `)
  })

  test("allows a state seed computed on a render call", () => {
    assertNoOffenses(dedent`
      <%# herb:state (expanded: false) %>
      <%= render "shared/album_card", state: { open: expanded && album.featured? } %>
    `)
  })

  test("still flags a state computed into a render call's local", () => {
    expectOffense("`attempts + 1` computes with the state `attempts`. The client cannot run Ruby to keep the result current. Show the value with `<%= attempts %>`, or declare a second state for the computed answer and set it from app code.")

    assertOffenses(dedent`
      <%# herb:state (attempts: 0) %>
      <%= render "shared/album_card", tries: attempts + 1 %>
    `)
  })

  test("allows a symbol that shares a state's name", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (open: false) %>
      <%= form.check_box :open %>
      <%= form.check_box :open? %>
    `)
  })

  test("allows a string that shares a state's name", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (open: false) %>
      <%= t(".open") %>
      <%= t('open') %>
      <%= label_tag "open", "Open it", class: "open" %>
    `)
  })

  test("allows an action string passed to a partial", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (draft: "") %>
      <%= render "shared/field", data: { herb_set: "input->draft=$value" } %>
    `)
  })

  test("allows a condition on a string that shares a state's name", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (open: false) %>
      <% if params[:open] %>Open<% end %>
      <% if mode == "open" %>Open<% end %>
    `)
  })

  test("allows a label, a percent literal or a regexp that shares a state's name", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (open: false) %>
      <%= helper(open: false) %>
      <%= t(%q(open)) %>
      <%= helper(%s(open)) %>
      <%= helper(/open/) %>
      <%= format_value(/["]/, "open") %>
    `)
  })

  test("still flags a state read next to literals that look like strings", () => {
    expectOffense("`format_value(?', open)` computes with the state `open`. The client cannot run Ruby to keep the result current. Show the value with `<%= open %>`, or declare a second state for the computed answer and set it from app code.")
    expectOffense('`format_value(/["]/, open)` computes with the state `open`. The client cannot run Ruby to keep the result current. Show the value with `<%= open %>`, or declare a second state for the computed answer and set it from app code.')
    expectOffense('`"#{format_value(/[}]/, open)}"` computes with the state `open`. The client cannot run Ruby to keep the result current. Show the value with `<%= open %>`, or declare a second state for the computed answer and set it from app code.')
    expectOffense("`helper(/#{open}/)` computes with the state `open`. The client cannot run Ruby to keep the result current. Show the value with `<%= open %>`, or declare a second state for the computed answer and set it from app code.")
    expectOffense("`%Q(#{open})` computes with the state `open`. The client cannot run Ruby to keep the result current. Show the value with `<%= open %>`, or declare a second state for the computed answer and set it from app code.")
    expectOffense("`format_value(flag ? 0 :count)` computes with the state `count`. The client cannot run Ruby to keep the result current. Show the value with `<%= count %>`, or declare a second state for the computed answer and set it from app code.")
    expectOffense("`helper({ open: })` computes with the state `open`. The client cannot run Ruby to keep the result current. Show the value with `<%= open %>`, or declare a second state for the computed answer and set it from app code.")

    assertOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (open: false, count: 0) %>
      <%= format_value(?', open) %>
      <%= format_value(/["]/, open) %>
      <%= "#{format_value(/[}]/, open)}" %>
      <%= helper(/#{open}/) %>
      <%= %Q(#{open}) %>
      <%= format_value(flag ? 0 :count) %>
      <%= helper({ open: }) %>
    `)
  })

  test("still flags a state read by an operator write", () => {
    expectOffense("`count += 1` computes with the state `count`. The client cannot run Ruby to keep the result current. Show the value with `<%= count %>`, or declare a second state for the computed answer and set it from app code.")
    expectOffense("`count ||= 1` computes with the state `count`. The client cannot run Ruby to keep the result current. Show the value with `<%= count %>`, or declare a second state for the computed answer and set it from app code.")
    expectOffense("`count &&= 1` computes with the state `count`. The client cannot run Ruby to keep the result current. Show the value with `<%= count %>`, or declare a second state for the computed answer and set it from app code.")

    assertOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (count: 0) %>
      <%= count += 1 %>
      <%= count ||= 1 %>
      <%= count &&= 1 %>
    `)
  })

  test("leaves a plain assignment to the server writes rule", () => {
    assertNoOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (count: 0) %>
      <%= count = 1 %>
    `)
  })

  test("still flags a state read inside string interpolation", () => {
    expectOffense("`\"#{open} items\"` computes with the state `open`. The client cannot run Ruby to keep the result current. Show the value with `<%= open %>`, or declare a second state for the computed answer and set it from app code.")

    assertOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (open: false) %>
      <%= "#{open} items" %>
    `)
  })

  test("still flags a state read next to a symbol of the same name", () => {
    expectOffense("`form.check_box :open, checked: open` computes with the state `open`. The client cannot run Ruby to keep the result current. Show the value with `<%= open %>`, or declare a second state for the computed answer and set it from app code.")

    assertOffenses(dedent`
      <%# herb:slots client %>
      <%# herb:state (open: false) %>
      <%= form.check_box :open, checked: open %>
    `)
  })

  test("scopes item states to their loop", () => {
    assertNoOffenses(dedent`
      <% @rows.each do |row| %>
        <%# herb:state (starred: false) %>
        <% if starred? %>Starred<% end %>
      <% end %>
      <% if starred %>Outside<% end %>
    `)
  })
})
