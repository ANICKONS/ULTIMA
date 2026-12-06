import { Component } from 'react'

/**
 * Catches render errors below it and shows `fallback`. Changing `resetKey` (e.g. the route or
 * game id) clears the error.
 * @extends {Component<{ fallback: import('react').ComponentType<{ error: unknown, reset: () => void }>, resetKey?: unknown, children: any }, { error: unknown }>}
 */
export class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('UI error', error, info.componentStack)
  }

  componentDidUpdate(previous) {
    if (this.state.error !== null && previous.resetKey !== this.props.resetKey) this.setState({ error: null })
  }

  reset = () => this.setState({ error: null })

  render() {
    const { error } = this.state
    if (error === null) return this.props.children
    const Fallback = this.props.fallback
    return <Fallback error={error} reset={this.reset} />
  }
}
